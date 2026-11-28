import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const safeStorageMock = vi.hoisted(() => ({
  isEncryptionAvailable: vi.fn(() => true),
  getSelectedStorageBackend: vi.fn(() => 'gnome_libsecret'),
  encryptString: vi.fn((value: string) => Buffer.from(`enc:${value}`, 'utf8')),
  decryptString: vi.fn((buf: Buffer) => {
    const raw = buf.toString('utf8')
    if (!raw.startsWith('enc:')) throw new Error('corrupt ciphertext')
    return raw.slice(4)
  })
}))

vi.mock('electron', () => ({
  safeStorage: safeStorageMock
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

import {
  type DialogistStoredCredentials,
  EnterpriseCredentialStore,
  type EnterpriseCredentialCipher,
  isOsProtectedKeyStoreAvailable
} from '../EnterpriseCredentialStore'

function sampleCredentials(overrides: Partial<DialogistStoredCredentials> = {}): DialogistStoredCredentials {
  return {
    accessToken: 'access-jwt-123',
    refreshToken: 'refresh-tok-456',
    expiresAt: Date.now() + 600_000,
    issuerUrl: 'https://id.dialogist.cc',
    activeOrgId: 'org-1',
    idToken: 'id-jwt-789',
    ...overrides
  }
}

describe('isOsProtectedKeyStoreAvailable', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    safeStorageMock.isEncryptionAvailable.mockReturnValue(true)
    safeStorageMock.getSelectedStorageBackend.mockReturnValue('gnome_libsecret')
  })

  it('rejects Linux basic_text backend even when safeStorage reports encryption available', () => {
    safeStorageMock.getSelectedStorageBackend.mockReturnValue('basic_text')
    expect(isOsProtectedKeyStoreAvailable('linux')).toBe(false)
    expect(isOsProtectedKeyStoreAvailable('darwin')).toBe(true)
  })

  it('returns false when encryption is unavailable or safeStorage throws', () => {
    safeStorageMock.isEncryptionAvailable.mockReturnValue(false)
    expect(isOsProtectedKeyStoreAvailable('linux')).toBe(false)

    safeStorageMock.isEncryptionAvailable.mockImplementation(() => {
      throw new Error('not initialized')
    })
    expect(isOsProtectedKeyStoreAvailable('darwin')).toBe(false)
  })
})

describe('EnterpriseCredentialStore', () => {
  let tmpDir: string
  let filePath: string

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dialogist-cred-store-'))
    filePath = path.join(tmpDir, 'dialogist-credentials.json')
    vi.clearAllMocks()
    safeStorageMock.isEncryptionAvailable.mockReturnValue(true)
    safeStorageMock.getSelectedStorageBackend.mockReturnValue('gnome_libsecret')
  })

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('encrypts credentials with safeStorage and persists them with 0600 permissions', () => {
    const store = new EnterpriseCredentialStore({ getFilePath: () => filePath })
    const creds = sampleCredentials()

    store.save(creds)

    const rawOnDisk = readFileSync(filePath, 'utf8')
    expect(rawOnDisk).not.toContain(creds.accessToken)
    expect(rawOnDisk).not.toContain(creds.refreshToken)
    const parsed = JSON.parse(rawOnDisk) as { encrypted: boolean; payload?: string }
    expect(parsed.encrypted).toBe(true)
    expect(parsed.payload).toBeTypeOf('string')
    expect(statSync(filePath).mode & 0o777).toBe(0o600)

    expect(store.readState()).toEqual({
      issuerUrl: creds.issuerUrl,
      credentials: creds
    })
  })

  it('falls back to 0600 plaintext storage when OS keyring protection is unavailable', () => {
    const plainCipher: EnterpriseCredentialCipher = {
      isAvailable: () => false,
      encrypt: vi.fn(),
      decrypt: vi.fn()
    }
    const store = new EnterpriseCredentialStore({ getFilePath: () => filePath, cipher: plainCipher })
    const creds = sampleCredentials({ issuerUrl: 'https://sso.acme.internal' })

    store.save(creds)

    expect(plainCipher.encrypt).not.toHaveBeenCalled()
    expect(statSync(filePath).mode & 0o777).toBe(0o600)
    expect(store.get()).toEqual(creds)
  })

  it('preserves issuerUrl on clearSession and deletes file on clearAll', () => {
    const store = new EnterpriseCredentialStore({ getFilePath: () => filePath })
    store.save(sampleCredentials({ issuerUrl: 'https://sso.acme.internal' }))

    store.clearSession()
    expect(store.get()).toBeNull()
    expect(store.getIssuerUrl()).toBe('https://sso.acme.internal')

    store.clearAll()
    expect(store.getIssuerUrl()).toBe('https://id.dialogist.cc')
  })

  it('clears credentials when issuerUrl changes via setIssuerUrl', () => {
    const store = new EnterpriseCredentialStore({ getFilePath: () => filePath })
    store.save(sampleCredentials({ issuerUrl: 'https://id.dialogist.cc' }))

    store.setIssuerUrl('https://sso.acme.internal')
    expect(store.getIssuerUrl()).toBe('https://sso.acme.internal')
    expect(store.get()).toBeNull()
  })

  it('keeps credentials in memory fallback if writing to disk fails', () => {
    const store = new EnterpriseCredentialStore({
      getFilePath: () => path.join(os.devNull, 'invalid-dir', 'dialogist-credentials.json')
    })
    const creds = sampleCredentials()

    store.save(creds)
    expect(store.get()).toEqual(creds)

    store.clearSession()
    expect(store.get()).toBeNull()
  })

  it('ignores corrupt JSON or undecryptable payloads gracefully without throwing', () => {
    const store = new EnterpriseCredentialStore({ getFilePath: () => filePath })
    writeFileSync(filePath, '{not-json', 'utf8')
    expect(store.readState()).toEqual({ issuerUrl: 'https://id.dialogist.cc', credentials: null })

    writeFileSync(
      filePath,
      JSON.stringify({
        version: 1,
        encrypted: true,
        issuerUrl: 'https://sso.acme.internal',
        payload: Buffer.from('tampered', 'utf8').toString('base64')
      }),
      'utf8'
    )
    expect(store.readState()).toEqual({ issuerUrl: 'https://sso.acme.internal', credentials: null })
  })
})
