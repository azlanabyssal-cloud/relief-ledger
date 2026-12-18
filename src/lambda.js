// AWS Lambda entry point (Function URL or API Gateway HTTP API, payload v2). Same routes as the local server.
import { handle } from './app.js';

export const handler = async (event) => {
  const method = event.requestContext?.http?.method || 'GET';
  const path = event.rawPath || '/';
  let body = {};
  if (event.body) { try { body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body); } catch { body = {}; } }
  const out = await handle(method, path, body);
  return { statusCode: out.code, headers: { 'content-type': out.type }, body: out.body };
};
