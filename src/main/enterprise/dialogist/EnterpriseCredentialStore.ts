import { randomUUID } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { safeStorage } from 'electron'
import * as z from 'zod'

import { application } from '@application'
import { loggerService } from '@logger'
import { DIALOGIST_DEFAULT_ISSUER_URL } from '@shared/data/presets/dialogist'

const logger = loggerService.withContext('EnterpriseCredentialStore')
const CREDENTIALS_FILENAME = 'dialogist-credentials.json'

const storedSessionSchema = z
  .object({
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1),
    expiresAt: z.number().finite().positive(),
    issuerUrl: z.string().min(1),
    activeOrgId: z.string().min(1).nullable(),
    idToken: z.string().optional()
  })
  .strict()

const encryptedEnvelopeSchema = z
  .object({
    version: z.literal(1),
    encrypted: z.literal(true),
    issuerUrl: z.string().min(1),
    payload: z.string().min(1)
  })
  .strict()

const plainEnvelopeSchema = z
  .object({
    version: z.literal(1),
    encrypted: z.literal(false),
    issuerUrl: z.string().min(1),
    data: storedSessionSchema.nullable()
  })
  .strict()

const envelopeSchema = z.discriminatedUnion('encrypted', [encryptedEnvelopeSchema, plainEnvelopeSchema])

export type DialogistStoredCredentials = z.infer<typeof storedSessionSchema>

export interface EnterpriseCredentialCipher {
  isAvailable(): boolean
  encrypt(value: string): string
  decrypt(value: string): string
}

export function isOsProtectedKeyStoreAvailable(platform: NodeJS.Platform = process.platform): boolean {
  try {
    if (platform === 'linux') {
      return safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend() !== 'basic_text'
    }
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

const defaultElectronCipher: EnterpriseCredentialCipher = {
  isAvailable: () => isOsProtectedKeyStoreAvailable(process.platform),
  encrypt: (value) => safeStorage.encryptString(value).toString('base64'),
  decrypt: (value) => safeStorage.decryptString(Buffer.from(value, 'base64'))
}

function isMissingFileError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

export interface EnterpriseCredentialStoreOptions {
  getFilePath?: () => string
  cipher?: EnterpriseCredentialCipher
}

export interface DialogistPersistedState {
  issuerUrl: string
  credentials: DialogistStoredCredentials | null
}

/**
 * Encrypted file-backed store for Dialogist ID OIDC credentials.
 * Uses Electron safeStorage when OS keyring protection is available, and falls
 * back to 0600 file permissions (never SQLite) with a warning when unavailable.
 */
export class EnterpriseCredentialStore {
  private readonly getFilePath: () => string
  private readonly cipher: EnterpriseCredentialCipher
  private memoryFallback: DialogistPersistedState | null = null
  private warnedPlaintextFallback = false

  constructor(options: EnterpriseCredentialStoreOptions = {}) {
    this.getFilePath =
      options.getFilePath ?? (() => application.getPath('enterprise.credentials', CREDENTIALS_FILENAME))
    this.cipher = options.cipher ?? defaultElectronCipher
  }

  readState(): DialogistPersistedState {
    if (this.memoryFallback) {
      return { ...this.memoryFallback }
    }

    const filePath = this.getFilePath()
    let raw: string
    try {
      raw = readFileSync(filePath, 'utf8')
    } catch (error) {
      if (isMissingFileError(error)) {
        return { issuerUrl: DIALOGIST_DEFAULT_ISSUER_URL, credentials: null }
      }
      logger.warn('Failed to read enterprise credentials file', error as Error)
      return { issuerUrl: DIALOGIST_DEFAULT_ISSUER_URL, credentials: null }
    }

    let parsedJson: unknown
    try {
      parsedJson = JSON.parse(raw)
    } catch {
      logger.warn('Enterprise credentials file contains invalid JSON; ignoring')
      return { issuerUrl: DIALOGIST_DEFAULT_ISSUER_URL, credentials: null }
    }

    const envelope = envelopeSchema.safeParse(parsedJson)
    if (!envelope.success) {
      logger.warn('Enterprise credentials envelope failed validation; ignoring')
      return { issuerUrl: DIALOGIST_DEFAULT_ISSUER_URL, credentials: null }
    }

    if (!envelope.data.encrypted) {
      return {
        issuerUrl: envelope.data.issuerUrl,
        credentials: envelope.data.data
      }
    }

    if (!this.cipher.isAvailable()) {
      logger.warn('OS-protected key storage is unavailable; cannot decrypt stored Dialogist credentials')
      return { issuerUrl: envelope.data.issuerUrl, credentials: null }
    }

    try {
      const decryptedJson = JSON.parse(this.cipher.decrypt(envelope.data.payload)) as unknown
      const session = storedSessionSchema.safeParse(decryptedJson)
      if (!session.success) {
        logger.warn('Decrypted Dialogist credentials failed validation; ignoring')
        return { issuerUrl: envelope.data.issuerUrl, credentials: null }
      }
      return {
        issuerUrl: envelope.data.issuerUrl,
        credentials: session.data
      }
    } catch (error) {
      logger.warn('Failed to decrypt Dialogist credentials; re-authentication required', error as Error)
      return { issuerUrl: envelope.data.issuerUrl, credentials: null }
    }
  }

  get(): DialogistStoredCredentials | null {
    return this.readState().credentials
  }

  getIssuerUrl(): string {
    return this.readState().issuerUrl
  }

  setIssuerUrl(issuerUrl: string): void {
    const current = this.readState()
    const nextCredentials =
      current.credentials && current.credentials.issuerUrl === issuerUrl ? current.credentials : null
    this.writeState({ issuerUrl, credentials: nextCredentials })
  }

  save(credentials: DialogistStoredCredentials): void {
    const validated = storedSessionSchema.parse(credentials)
    this.writeState({ issuerUrl: validated.issuerUrl, credentials: validated })
  }

  clearSession(): void {
    const current = this.readState()
    this.writeState({ issuerUrl: current.issuerUrl, credentials: null })
  }

  clearAll(): void {
    this.memoryFallback = null
    const filePath = this.getFilePath()
    this.removeFile(filePath)
  }

  private writeState(state: DialogistPersistedState): void {
    const filePath = this.getFilePath()
    let envelope: z.infer<typeof envelopeSchema>

    if (state.credentials && this.cipher.isAvailable()) {
      envelope = {
        version: 1,
        encrypted: true,
        issuerUrl: state.issuerUrl,
        payload: this.cipher.encrypt(JSON.stringify(state.credentials))
      }
      this.memoryFallback = null
    } else {
      if (state.credentials && !this.warnedPlaintextFallback) {
        this.warnedPlaintextFallback = true
        logger.warn('OS-protected key storage is unavailable; storing Dialogist credentials with 0600 permissions')
      }
      envelope = {
        version: 1,
        encrypted: false,
        issuerUrl: state.issuerUrl,
        data: state.credentials
      }
    }

    try {
      mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 })
      const tempPath = `${filePath}.${randomUUID()}.tmp`
      writeFileSync(tempPath, `${JSON.stringify(envelope, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      chmodSync(tempPath, 0o600)
      renameSync(tempPath, filePath)
      chmodSync(filePath, 0o600)
      this.memoryFallback = null
    } catch (error) {
      logger.warn('Failed to persist Dialogist credentials to disk; keeping in memory only', error as Error)
      this.memoryFallback = { ...state }
    }
  }

  private removeFile(filePath: string): void {
    try {
      unlinkSync(filePath)
    } catch (error) {
      if (!isMissingFileError(error)) {
        logger.warn(`Failed to remove enterprise credentials file ${path.basename(filePath)}`, error as Error)
      }
    }
  }
}
