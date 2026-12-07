import crypto from 'node:crypto';

interface AdminSession {
  token: string;
  createdAt: number;
  expiresAt: number;
}

class ServerSecretVault {
  private runtimeSecrets = new Map<string, string>();
  private adminPasscodeHash: string | null = null;
  private adminSalt: string | null = null;
  private sessions = new Map<string, AdminSession>();
  private signingKey = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

  getSecret(secretRef: string): string | null {
    if (!['env:GEMINI_API_KEY', 'env:GROQ_API_KEY', 'env:OPENROUTER_API_KEY'].includes(secretRef)) return null;
    if (secretRef.startsWith('env:')) {
      const envName = secretRef.slice(4).trim();
      const val = process.env[envName];
      return val && val.trim() && !['DISABLED', `MY_${envName}`].includes(val.trim()) ? val.trim() : null;
    }
    if (secretRef.startsWith('vault:')) {
      return this.runtimeSecrets.get(secretRef) ?? null;
    }
    if (secretRef.startsWith('gsm:')) {
      // Google Cloud Secret Manager reference; check runtime cache or fallback env
      return this.runtimeSecrets.get(secretRef) ?? null;
    }
    return this.runtimeSecrets.get(secretRef) ?? null;
  }

  hasSecret(secretRef: string): boolean {
    const val = this.getSecret(secretRef);
    return Boolean(val && val.trim().length > 0);
  }

  storeSecret(providerId: string, apiKey: string): string {
    const sanitizedId = providerId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const version = Date.now();
    const gcpProject = process.env.GOOGLE_CLOUD_PROJECT_ID;
    const ref = gcpProject
      ? `gsm:projects/${gcpProject}/secrets/apiks-${sanitizedId}/versions/${version}`
      : `vault:${sanitizedId}:v${version}`;
    this.runtimeSecrets.set(ref, apiKey.trim());
    return ref;
  }

  rotateSecret(oldRef: string, providerId: string, newApiKey: string): string {
    if (oldRef && !oldRef.startsWith('env:')) {
      this.runtimeSecrets.delete(oldRef);
    }
    return this.storeSecret(providerId, newApiKey);
  }

  deleteSecret(secretRef: string): void {
    if (secretRef && !secretRef.startsWith('env:')) {
      this.runtimeSecrets.delete(secretRef);
    }
  }

  // Admin Passcode Management (server-side scrypt + env override)
  isAdminConfigured(): boolean {
    return Boolean(
      (process.env.ADMIN_ACCESS_CODE && process.env.ADMIN_ACCESS_CODE.trim().length > 0) ||
        this.adminPasscodeHash
    );
  }

  claimInitialAdminPasscode(passcode: string): { ok: boolean; error?: string } {
    if (this.isAdminConfigured()) {
      return { ok: false, error: 'Admin passcode is already configured.' };
    }
    if (!passcode || passcode.trim().length < 6) {
      return { ok: false, error: 'Passcode must be at least 6 characters.' };
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(passcode.trim(), salt, 64).toString('hex');
    this.adminSalt = salt;
    this.adminPasscodeHash = derived;
    return { ok: true };
  }

  verifyAdminPasscode(passcode: string): boolean {
    const envCode = process.env.ADMIN_ACCESS_CODE?.trim();
    if (envCode && envCode.length > 0) {
      const a = Buffer.from(passcode.trim());
      const b = Buffer.from(envCode);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    }
    if (!this.adminPasscodeHash || !this.adminSalt) {
      return false;
    }
    const derived = crypto.scryptSync(passcode.trim(), this.adminSalt, 64);
    const stored = Buffer.from(this.adminPasscodeHash, 'hex');
    return derived.length === stored.length && crypto.timingSafeEqual(derived, stored);
  }

  createAdminSession(): string {
    const expiry = Date.now() + 8 * 3600 * 1000;
    const payload = `${expiry}.${crypto.randomBytes(32).toString('hex')}`;
    const sig = crypto.createHmac('sha256', process.env.SESSION_SECRET || this.signingKey).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  verifyAdminSession(authHeader?: string): boolean {
    if (!authHeader?.startsWith('Bearer ')) return false;
    const token = authHeader.slice(7).trim();
    const parts = token.split('.');
    if (parts.length !== 3 || !/^\d+$/.test(parts[0]) || !/^[a-f0-9]{64}$/.test(parts[1]) || !/^[a-f0-9]{64}$/.test(parts[2])) return false;
    if (Number(parts[0]) <= Date.now()) return false;
    const expected = crypto.createHmac('sha256', process.env.SESSION_SECRET || this.signingKey).update(`${parts[0]}.${parts[1]}`).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(parts[2], 'hex'), Buffer.from(expected, 'hex'));
  }

  revokeAdminSession(authHeader?: string): void {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return;
    const token = authHeader.slice(7).trim();
    this.sessions.delete(token);
  }
}

export const secretVault = new ServerSecretVault();
