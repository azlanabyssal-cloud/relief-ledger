// AWS Lambda entry point (Function URL or API Gateway HTTP API, payload v2). Same routes as the local server.
import { handle } from './app.js';

export const handler = async (event) => {
  const method = event.requestContext?.http?.method || 'GET';
  const path = event.rawPath || '/';
  let body = {};
  if (event.body) { try { body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body); } catch { return { statusCode: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ok: false, error: 'invalid JSON' }) }; } }
  const out = await handle(method, path, body, event.headers?.authorization, event.headers?.['x-request-id'] || event.requestContext?.requestId, event.headers?.['x-sandbox'], event.requestContext?.authorizer?.jwt?.claims);   // set by API Gateway, never by the client
  return { statusCode: out.code, headers: { 'content-type': out.type, ...out.headers }, body: out.body };
};
