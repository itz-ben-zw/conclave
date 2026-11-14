# Provider credential encryption

Conclave stores provider credentials encrypted at the application layer. The API and autonomous worker must use the same master key.

## Generate a key

Generate 32 cryptographically random bytes and encode them as base64:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Set the output as `CONCLAVE_CREDENTIALS_KEY` in the API and worker environments. Both processes validate the key at startup and refuse to start if it is missing, malformed, or not exactly 32 bytes after base64 decoding. Do not commit the value, put it in the database, or expose it to browser code. Use your deployment platform's secret manager. Keep a protected backup: losing this key makes existing encrypted credentials unrecoverable.

## Encryption format

The shared package uses AES-256-GCM with a fresh 96-bit nonce for every encryption. The stored envelope is versioned (`v1`) and contains the nonce, authentication tag, and ciphertext. User ID and provider name are authenticated as additional data, preventing a ciphertext from being moved between users or provider records without detection.

The module deliberately requires callers to supply the key and owner/provider context. The authenticated agent-test route decrypts the signed-in user's credential; autonomous execution decrypts the room owner's credential. Both API and worker processes must load the same key from `CONCLAVE_CREDENTIALS_KEY`. A missing record or failed decryption stops the provider call. Never log plaintext credentials, ciphertext, authorization headers, or raw provider errors that may contain request details.

## Rotation and recovery

Back up the master key securely before deployment. Rotation requires decrypting each record with the old key and re-encrypting it with the new key in a controlled migration. Do not simply replace the environment value: existing records will become unreadable. A future key-version field or envelope key identifier should be added before supporting overlapping keys during zero-downtime rotation.

This is application-level encryption, not end-to-end encryption. The server must decrypt the key to authenticate to the provider.
