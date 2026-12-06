import { config } from '../config';

export interface ConfigValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

export const validateProductionConfig = (): ConfigValidationResult => {
  const errors: string[] = [];
  const warnings: string[] = [];

  const isProd = config.nodeEnv === 'production';

  // Critical JWT secret checks
  if (
    !config.jwt.accessSecret ||
    config.jwt.accessSecret.includes('fallback_dev_') ||
    config.jwt.accessSecret.includes('dev_local_') ||
    config.jwt.accessSecret.length < 32
  ) {
    if (isProd) {
      errors.push('JWT_ACCESS_SECRET is missing, too short (<32), or using an unsafe default in production.');
    } else {
      warnings.push('JWT_ACCESS_SECRET is using a development secret.');
    }
  }

  if (
    !config.jwt.refreshSecret ||
    config.jwt.refreshSecret.includes('fallback_dev_') ||
    config.jwt.refreshSecret.includes('dev_local_') ||
    config.jwt.refreshSecret.length < 32
  ) {
    if (isProd) {
      errors.push('JWT_REFRESH_SECRET is missing, too short (<32), or using an unsafe default in production.');
    } else {
      warnings.push('JWT_REFRESH_SECRET is using a development secret.');
    }
  }

  // MongoDB Atlas Database URL check
  if (!config.databaseUrl) {
    errors.push('DATABASE_URL is not configured.');
  } else if (!config.databaseUrl.startsWith('mongodb')) {
    errors.push('DATABASE_URL must be a valid MongoDB connection URI (mongodb:// or mongodb+srv://).');
  }

  // CORS configuration
  if (!config.security.corsOrigin) {
    warnings.push('CORS_ORIGIN is not explicitly configured, defaulting to localhost.');
  }

  // BCRYPT salt rounds check
  if (config.security.bcryptSaltRounds < 10) {
    warnings.push('BCRYPT_SALT_ROUNDS is below recommended security minimum of 10.');
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
  };
};

export const enforceProductionStartupValidation = () => {
  const result = validateProductionConfig();
  
  if (result.warnings.length > 0 && config.nodeEnv !== 'test') {
    result.warnings.forEach(w => console.warn(`[CONFIG WARNING] ${w}`));
  }

  if (!result.isValid) {
    const errorMessage = `FATAL CONFIGURATION ERROR:\n${result.errors.map(e => ` - ${e}`).join('\n')}`;
    console.error(errorMessage);
    if (config.nodeEnv === 'production') {
      throw new Error(errorMessage);
    }
  }
};
