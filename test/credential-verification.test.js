const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const setupCredentialVerification = require('../credential-verification');

const id = 'A'.repeat(32);

async function withServer({ credential = true, issued = true } = {}, run) {
  const calls = [];
  const app = express();
  const db = { async execute(statement) {
    calls.push(statement);
    if (statement.sql.includes('SELECT CASE WHEN')) return { rows: credential ? [{
      student_name: 'Example Student', title: 'Web Development', credential_type: 'certificate',
      approved_at: '2026-11-26', partner_university: '',
    }] : [] };
    if (statement.sql.includes('SELECT student_id,course_id')) return { rows: credential ? [{ student_id: 12, course_id: 7 }] : [] };
    return { rows: [] };
  } };
  const renderCredential = async (row, format) => {
    assert.equal(format, 'pdf');
    assert.equal(row.certificateId, id);
    return Buffer.from('%PDF-1.7 test certificate');
  };
  setupCredentialVerification({ app, db,
    getIssuedCredential: async () => issued ? { certificateId: id, credential_type: 'certificate', code: 'WEB101' } : null,
    renderCredential,
  });
  const invoke = async (path) => {
    const route = app._router.stack.map(layer => layer.route).find(candidate => candidate && candidate.path === path);
    assert.ok(route, `Missing route ${path}`);
    const handler = route.stack[0].handle;
    const req = { params: { certificateId: id } };
    const result = { headers: {}, statusCode: 200, body: undefined };
    const res = {
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = JSON.parse(JSON.stringify(value)); return this; },
      type(value) { result.headers['Content-Type'] = value; return this; },
      setHeader(name, value) { result.headers[name.toLowerCase()] = value; return this; },
      send(value) { result.body = value; return this; },
      sendStatus(code) { result.statusCode = code; return this; },
    };
    await handler(req, res);
    return result;
  };
  await run(invoke, calls);
}

test('verification returns the public inline PDF URL for valid certificates', async () => {
  await withServer({}, async invoke => {
    const response = await invoke('/api/verify/:certificateId');
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, {
      valid: true, institution: 'Herald Trainer & Consultant', studentName: 'Example Student',
      courseName: 'Web Development', credentialType: 'certificate', completionDate: '2026-11-26',
      pdfUrl: `/verify/${id}/certificate.pdf`,
    });
  });
});

test('public certificate PDF route renders and serves the entire PDF inline', async () => {
  await withServer({}, async invoke => {
    const response = await invoke('/verify/:certificateId/certificate.pdf');
    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /application\/pdf/);
    assert.match(response.headers['content-disposition'], /^inline;/);
    assert.equal(response.body.toString(), '%PDF-1.7 test certificate');
  });
});

test('unissued credentials cannot access a PDF', async () => {
  await withServer({ credential: false }, async invoke => {
    const response = await invoke('/verify/:certificateId/certificate.pdf');
    assert.equal(response.statusCode, 404);
  });
});

test('verification page includes an embedded PDF viewer that loads after verification', async () => {
  await withServer({}, async invoke => {
    const response = await invoke('/verify/:certificateId');
    const html = response.body;
    assert.equal(response.statusCode, 200);
    assert.match(html, /<iframe id="certificate" title="Verified certificate PDF"><\/iframe>/);
    assert.match(html, /pdf\.src=d\.pdfUrl/);
    assert.match(html, /pdf\.style\.display='block'/);
  });
});
