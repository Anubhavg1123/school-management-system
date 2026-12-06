import { prisma } from '../prisma';
import { AppError } from '../middleware/errorHandler';
import { AuditService } from './audit.service';
import { hashPassword, validatePasswordStrength } from '../utils/password';
import { UserRoleEnum, UserStatusEnum, RegistrationStatusEnum } from '../types';
import { generateNextCampusId } from '../utils/id-generator';

export class UserService {
  static async getUsers(query: {
    page?: number;
    limit?: number;
    search?: string;
    role?: string;
    status?: string;
    userCategory?: string;
  }) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (query.status) {
      where.status = query.status;
    }

    if (query.userCategory) {
      where.userCategory = query.userCategory;
    }

    if (query.search) {
      const search = query.search.toLowerCase();
      where.OR = [
        { email: { contains: search } },
        { username: { contains: search } },
        { firstName: { contains: search } },
        { lastName: { contains: search } },
        { whatsAppNumber: { contains: search } },
      ];
    }

    if (query.role) {
      where.userRoles = {
        some: {
          role: {
            name: query.role,
          },
        },
      };
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          username: true,
          firstName: true,
          lastName: true,
          phone: true,
          whatsAppNumber: true,
          altPhone: true,
          dob: true,
          gender: true,
          address: true,
          emergencyContactName: true,
          emergencyContactPhone: true,
          userCategory: true,
          status: true,
          activeRole: true,
          failedLoginAttempts: true,
          lockoutUntil: true,
          lastLoginAt: true,
          createdAt: true,
          userRoles: {
            include: {
              role: true,
            },
          },
          facultyProfile: true,
          nonFacultyProfile: true,
          studentProfile: true,
        },
      }),
      prisma.user.count({ where }),
    ]);

    return {
      users,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  static async getUserById(id: string) {
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
        phone: true,
        whatsAppNumber: true,
        altPhone: true,
        dob: true,
        gender: true,
        address: true,
        emergencyContactName: true,
        emergencyContactPhone: true,
        userCategory: true,
        idProofType: true,
        idProofNumber: true,
        status: true,
        activeRole: true,
        failedLoginAttempts: true,
        lockoutUntil: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: {
                  include: {
                    permission: true,
                  },
                },
              },
            },
          },
        },
        facultyProfile: true,
        nonFacultyProfile: true,
        studentProfile: {
          include: {
            section: {
              include: {
                class: true,
              },
            },
            guardians: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
    }

    return user;
  }

  static async createUser(
    data: {
      email: string;
      username: string;
      password?: string;
      firstName: string;
      lastName: string;
      phone?: string;
      whatsAppNumber?: string;
      altPhone?: string;
      dob?: string;
      gender?: string;
      address?: string;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
      userCategory?: string;
      role: string;
      designation?: string;
      employeeCode?: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const existingEmail = await prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
    if (existingEmail) {
      throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
    }

    const existingUsername = await prisma.user.findFirst({ where: { username: data.username.toLowerCase() } });
    if (existingUsername) {
      throw new AppError('This username is already taken.', 409, 'USERNAME_TAKEN');
    }

    if (['HOD', 'CLASS_COORDINATOR'].includes(data.role)) {
      throw new AppError(`Role '${data.role}' is deprecated or scoped per Section, not a global role.`, 400, 'INVALID_ROLE');
    }

    const targetRole = await prisma.role.findUnique({ where: { name: data.role } });
    if (!targetRole) {
      throw new AppError(`Role '${data.role}' is invalid.`, 400, 'INVALID_ROLE');
    }

    const initialPassword = data.password || 'Welcome@Secure2026!';
    const passwordHash = await hashPassword(initialPassword);
    const code = data.employeeCode || `ID-${Date.now().toString().slice(-6)}`;

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: data.email.toLowerCase(),
          username: data.username.toLowerCase(),
          passwordHash,
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone || null,
          whatsAppNumber: data.whatsAppNumber || null,
          altPhone: data.altPhone || null,
          dob: data.dob ? new Date(data.dob) : null,
          gender: data.gender || null,
          address: data.address || null,
          emergencyContactName: data.emergencyContactName || null,
          emergencyContactPhone: data.emergencyContactPhone || null,
          userCategory: data.userCategory || 'TEACHING_STAFF',
          status: UserStatusEnum.ACTIVE,
          activeRole: data.role,
        },
      });

      await tx.userRole.create({
        data: {
          userId: user.id,
          roleId: targetRole.id,
          isPrimary: true,
          assignedBy: actorId,
        },
      });

      if (data.role === UserRoleEnum.FACULTY) {
        await tx.faculty.create({
          data: {
            userId: user.id,
            employeeCode: code,
            designation: data.designation || 'TEACHER',
            status: 'ACTIVE',
          },
        });
      } else if (data.role === UserRoleEnum.NON_FACULTY || data.role === UserRoleEnum.OFFICE_ADMIN) {
        await tx.nonFacultyStaff.create({
          data: {
            userId: user.id,
            employeeCode: code,
            jobTitle: data.designation || (data.role === UserRoleEnum.OFFICE_ADMIN ? 'OFFICE_ADMIN' : 'STAFF'),
            departmentOrUnit: data.role === UserRoleEnum.OFFICE_ADMIN ? 'ACADEMIC_OFFICE' : 'OPERATIONS',
            status: 'ACTIVE',
          },
        });
      }

      return user;
    });

    await AuditService.log({
      userId: actorId,
      action: 'USER_CREATED_BY_ADMIN',
      entityType: 'User',
      entityId: result.id,
      afterState: { email: result.email, role: data.role },
      ipAddress,
    });

    return result;
  }

  static async updateUser(
    id: string,
    data: {
      firstName?: string;
      lastName?: string;
      phone?: string;
      whatsAppNumber?: string;
      altPhone?: string;
      dob?: string;
      gender?: string;
      address?: string;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
      userCategory?: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        firstName: data.firstName ?? user.firstName,
        lastName: data.lastName ?? user.lastName,
        phone: data.phone !== undefined ? data.phone : user.phone,
        whatsAppNumber: data.whatsAppNumber !== undefined ? data.whatsAppNumber : user.whatsAppNumber,
        altPhone: data.altPhone !== undefined ? data.altPhone : user.altPhone,
        dob: data.dob ? new Date(data.dob) : user.dob,
        gender: data.gender !== undefined ? data.gender : user.gender,
        address: data.address !== undefined ? data.address : user.address,
        emergencyContactName: data.emergencyContactName !== undefined ? data.emergencyContactName : user.emergencyContactName,
        emergencyContactPhone: data.emergencyContactPhone !== undefined ? data.emergencyContactPhone : user.emergencyContactPhone,
        userCategory: data.userCategory !== undefined ? data.userCategory : user.userCategory,
      },
    });

    await AuditService.log({
      userId: actorId,
      action: 'USER_PROFILE_UPDATED',
      entityType: 'User',
      entityId: id,
      beforeState: { firstName: user.firstName, lastName: user.lastName, phone: user.phone },
      afterState: { firstName: updated.firstName, lastName: updated.lastName, phone: updated.phone },
      ipAddress,
    });

    return updated;
  }

  static async assignOperationalRole(
    userId: string,
    data: {
      role: string;
      designation?: string;
      employeeOrAdmissionCode?: string;
      reason?: string;
    },
    actorId: string,
    ipAddress?: string
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { userRoles: { include: { role: true } } },
    });

    if (!user) {
      throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
    }

    if (['HOD', 'CLASS_COORDINATOR'].includes(data.role)) {
      throw new AppError(`Operational role '${data.role}' is invalid in School mode.`, 400, 'INVALID_ROLE');
    }

    const targetRole = await prisma.role.findUnique({ where: { name: data.role } });
    if (!targetRole) {
      throw new AppError(`Operational role '${data.role}' is invalid.`, 400, 'INVALID_ROLE');
    }

    const previousRole = user.userRoles.find((r) => r.isPrimary)?.role.name || user.activeRole || null;
    const code = data.employeeOrAdmissionCode || `ID-${Date.now().toString().slice(-6)}`;

    const existingStudent =
      data.role === UserRoleEnum.STUDENT
        ? await prisma.student.findUnique({ where: { userId } })
        : null;
    const generatedCampusId =
      data.role === UserRoleEnum.STUDENT && !existingStudent
        ? await generateNextCampusId(actorId)
        : null;

    await prisma.$transaction(async (tx) => {
      // 1. Clear old roles
      await tx.userRole.deleteMany({ where: { userId } });

      // 2. Insert new primary role
      await tx.userRole.create({
        data: {
          userId,
          roleId: targetRole.id,
          isPrimary: true,
          assignedBy: actorId,
        },
      });

      // 3. Activate user account and set activeRole
      await tx.user.update({
        where: { id: userId },
        data: {
          status: UserStatusEnum.ACTIVE,
          activeRole: data.role,
        },
      });

      // 4. Update registration request if exists
      const reg = await tx.registrationRequest.findUnique({ where: { userId } });
      if (reg && reg.status !== RegistrationStatusEnum.REJECTED) {
        await tx.registrationRequest.update({
          where: { id: reg.id },
          data: {
            status: RegistrationStatusEnum.APPROVED,
          },
        });
      }

      // 5. Create or update profile records
      if (data.role === UserRoleEnum.FACULTY) {
        await tx.faculty.upsert({
          where: { userId },
          update: {
            designation: data.designation || 'TEACHER',
            status: 'ACTIVE',
          },
          create: {
            userId,
            employeeCode: code,
            designation: data.designation || 'TEACHER',
            status: 'ACTIVE',
          },
        });
      } else if (data.role === UserRoleEnum.NON_FACULTY || data.role === UserRoleEnum.OFFICE_ADMIN) {
        await tx.nonFacultyStaff.upsert({
          where: { userId },
          update: {
            jobTitle: data.designation || (data.role === UserRoleEnum.OFFICE_ADMIN ? 'OFFICE_ADMIN' : 'STAFF'),
            departmentOrUnit: data.role === UserRoleEnum.OFFICE_ADMIN ? 'ACADEMIC_OFFICE' : 'OPERATIONS',
            status: 'ACTIVE',
          },
          create: {
            userId,
            employeeCode: code,
            jobTitle: data.designation || (data.role === UserRoleEnum.OFFICE_ADMIN ? 'OFFICE_ADMIN' : 'STAFF'),
            departmentOrUnit: data.role === UserRoleEnum.OFFICE_ADMIN ? 'ACADEMIC_OFFICE' : 'OPERATIONS',
            status: 'ACTIVE',
          },
        });
      } else if (data.role === UserRoleEnum.STUDENT && generatedCampusId) {
        await tx.student.upsert({
          where: { userId },
          update: { status: 'ACTIVE' },
          create: {
            userId,
            campusId: generatedCampusId,
            admissionNumber: data.employeeOrAdmissionCode || `ADM-${generatedCampusId}`,
            status: 'ACTIVE',
          },
        });
      }

      // 6. Notification
      await tx.notification.create({
        data: {
          userId,
          title: 'Operational Role Assigned',
          message: `Your operational role has been set to '${targetRole.displayName}'. Your portal account is now active.`,
          type: 'APPROVAL',
        },
      });
    });

    // 7. Audit Log
    await AuditService.log({
      userId: actorId,
      action: 'USER_ROLE_ASSIGNED',
      entityType: 'UserRole',
      entityId: userId,
      beforeState: { previousRole, previousStatus: user.status },
      afterState: { assignedRole: data.role, assignedBy: actorId, reason: data.reason || 'Operational role assigned by Principal' },
      ipAddress,
    });

    return this.getUserById(userId);
  }

  static async assignRoles(
    id: string,
    roles: Array<{ roleName: string; isPrimary?: boolean }>,
    actorId: string,
    ipAddress?: string,
    reason?: string
  ) {
    const user = await prisma.user.findUnique({
      where: { id },
      include: { userRoles: { include: { role: true } } },
    });

    if (!user) {
      throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
    }

    if (roles.length === 0) {
      throw new AppError('At least one role must be assigned.', 400, 'ROLE_REQUIRED');
    }

    const previousRoles = user.userRoles.map((ur) => ur.role.name);
    const primaryRoleName = roles.find((r) => r.isPrimary)?.roleName || roles[0].roleName;
    if (['HOD', 'CLASS_COORDINATOR'].includes(primaryRoleName)) {
      throw new AppError(`Role '${primaryRoleName}' is invalid in School mode.`, 400, 'INVALID_ROLE');
    }

    await prisma.$transaction(async (tx) => {
      // Clear old roles
      await tx.userRole.deleteMany({ where: { userId: id } });

      // Insert new roles
      for (const r of roles) {
        const roleRecord = await tx.role.findUnique({ where: { name: r.roleName } });
        if (!roleRecord) {
          throw new AppError(`Role '${r.roleName}' not found.`, 400, 'ROLE_NOT_FOUND');
        }

        await tx.userRole.create({
          data: {
            userId: id,
            roleId: roleRecord.id,
            isPrimary: r.isPrimary ?? (r.roleName === primaryRoleName),
            assignedBy: actorId,
          },
        });
      }

      // Sync linked registration request if awaiting role assignment
      const reg = await tx.registrationRequest.findUnique({ where: { userId: id } });
      if (reg && reg.status !== RegistrationStatusEnum.REJECTED) {
        await tx.registrationRequest.update({
          where: { id: reg.id },
          data: { status: RegistrationStatusEnum.APPROVED },
        });
      }

      // If user was pending role assignment, activate now
      if (
        user.status === UserStatusEnum.PENDING_APPROVAL ||
        user.status === UserStatusEnum.APPROVED_PENDING_ROLE ||
        user.status === 'APPROVED_PENDING_ROLE'
      ) {
        await tx.user.update({
          where: { id },
          data: {
            status: UserStatusEnum.ACTIVE,
            activeRole: primaryRoleName,
          },
        });
      } else {
        await tx.user.update({
          where: { id },
          data: {
            activeRole: primaryRoleName,
          },
        });
      }
    });

    await AuditService.log({
      userId: actorId,
      action: 'USER_ROLES_MODIFIED',
      entityType: 'User',
      entityId: id,
      beforeState: { previousRoles, previousStatus: user.status },
      afterState: { roles, primaryRole: primaryRoleName, reason: reason || 'Roles updated by Administrator' },
      ipAddress,
    });

    return this.getUserById(id);
  }

  static async resetUserPassword(
    id: string,
    newPassword?: string,
    actorId?: string,
    ipAddress?: string
  ) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
    }

    const pass = newPassword || 'Password@Reset2026!';
    const strength = validatePasswordStrength(pass);
    if (!strength.valid) {
      throw new AppError(strength.message || 'Weak password provided.', 400, 'WEAK_PASSWORD');
    }

    const passwordHash = await hashPassword(pass);

    await prisma.$transaction([
      prisma.user.update({
        where: { id },
        data: {
          passwordHash,
          failedLoginAttempts: 0,
          lockoutUntil: null,
        },
      }),
      // Revoke all existing sessions
      prisma.refreshToken.updateMany({
        where: { userId: id, isRevoked: false },
        data: { isRevoked: true },
      }),
    ]);

    await AuditService.log({
      userId: actorId || id,
      action: 'ADMIN_USER_PASSWORD_RESET',
      entityType: 'User',
      entityId: id,
      ipAddress,
    });

    return { message: 'Password has been reset successfully. All active user sessions revoked.' };
  }

  static async getUserAuditTrail(id: string) {
    return prisma.auditLog.findMany({
      where: {
        OR: [{ userId: id }, { entityId: id }],
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  static async updateUserStatus(
    id: string,
    status: string,
    actorId: string,
    ipAddress?: string
  ) {
    const validStatuses = Object.values(UserStatusEnum);
    if (!validStatuses.includes(status as any)) {
      throw new AppError(`Invalid status: ${status}. Valid options: ${validStatuses.join(', ')}`, 400, 'INVALID_STATUS');
    }

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
    }

    const updateData: any = { status };

    if (status === UserStatusEnum.ACTIVE) {
      updateData.failedLoginAttempts = 0;
      updateData.lockoutUntil = null;
    }

    const updated = await prisma.user.update({
      where: { id },
      data: updateData,
    });

    await AuditService.log({
      userId: actorId,
      action: 'USER_STATUS_CHANGED',
      entityType: 'User',
      entityId: id,
      beforeState: { status: user.status },
      afterState: { status: updated.status },
      ipAddress,
    });

    return updated;
  }

  static async getRoles() {
    return prisma.role.findMany({
      include: {
        rolePermissions: {
          include: {
            permission: true,
          },
        },
      },
    });
  }

  static async getPermissions() {
    return prisma.permission.findMany({
      orderBy: [{ module: 'asc' }, { code: 'asc' }],
    });
  }
}
