// node --test src/datos/appsConectadas.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appDe } from './appsConectadas.ts'

test('reconoce las vueltas de Claude y ChatGPT', () => {
  assert.equal(appDe('https://claude.ai/api/mcp/auth_callback'), 'Claude')
  assert.equal(appDe('https://claude.com/api/mcp/auth_callback?code=x'), 'Claude')
  assert.equal(appDe('https://chatgpt.com/connector_platform_oauth_redirect'), 'ChatGPT')
  assert.equal(appDe('https://CHATGPT.com/connector/oauth/abc'), 'ChatGPT')
})

test('cualquier otra dirección no es una app conectable', () => {
  for (const direccion of [
    'http://claude.ai/api/mcp/auth_callback',
    'https://claude.ai.evil.com/callback',
    'https://evil.com/?r=https://claude.ai',
    'https://www.claude.ai/api/mcp/auth_callback',
    'https://claude.ai:8443/api/mcp/auth_callback',
    'https://usuario@claude.ai/api/mcp/auth_callback',
    'http://localhost:3000/callback',
    'claude.ai',
    '',
  ]) {
    assert.equal(appDe(direccion), null, direccion)
  }
})
