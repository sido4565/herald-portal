function setupCredentialVerification({ app, db, getIssuedCredential, renderCredential }) {
  app.get('/api/verify/:certificateId', async (req, res) => {
    const id = String(req.params.certificateId || '').toUpperCase();
    if (!/^[A-F0-9]{32}$/.test(id)) return res.status(404).json({ valid: false });
    const q = await db.execute({ sql: `SELECT CASE WHEN COALESCE(cc.credential_type,'certificate')='degree' THEN sc.award_name ELSE s.name END student_name,c.title,COALESCE(cc.credential_type,'certificate') credential_type,sc.approved_at,
        COALESCE(sc.partner_university,'') partner_university
      FROM student_credentials sc JOIN students s ON s.id=sc.student_id JOIN courses c ON c.id=sc.course_id
      LEFT JOIN course_credentials cc ON cc.course_id=c.id WHERE sc.certificate_id=? AND sc.approved=1 AND sc.course_completed=1 AND sc.fees_completed=1 LIMIT 1`, args: [id] });
    const row = q.rows[0];
    if (!row) return res.status(404).json({ valid: false });
    res.json({ valid: true, institution: 'Herald Trainer & Consultant', studentName: row.student_name,
      courseName: row.title, credentialType: row.credential_type, completionDate: row.approved_at,
      partnerUniversity: row.partner_university || undefined, pdfUrl: `/verify/${encodeURIComponent(id)}/certificate.pdf` });
  });

  app.get('/verify/:certificateId/certificate.pdf', async (req, res) => {
    try {
      const id = String(req.params.certificateId || '').toUpperCase();
      if (!/^[A-F0-9]{32}$/.test(id)) return res.sendStatus(404);
      const found = await db.execute({ sql: 'SELECT student_id,course_id FROM student_credentials WHERE certificate_id=? AND approved=1 AND course_completed=1 AND fees_completed=1 LIMIT 1', args: [id] });
      const item = found.rows[0];
      if (!item) return res.sendStatus(404);
      const row = await getIssuedCredential(Number(item.student_id), Number(item.course_id));
      if (!row || row.certificateId !== id) return res.sendStatus(404);
      const pdf = await renderCredential(row, 'pdf');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="Herald-${row.credential_type}-${row.code}-${id}.pdf"`);
      res.send(pdf);
    } catch (err) {
      console.error('Public credential PDF render failed:', err.stack || err.message);
      res.status(500).send('Could not display this academic document.');
    }
  });

  app.get('/verify/:certificateId', (req, res) => res.type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Certificate</title><style>html,body{width:100%;height:100%;margin:0;overflow:hidden}#certificate{display:none;width:100%;height:100%;border:0}</style><iframe id="certificate" title="Verified certificate PDF"></iframe><script>const pdf=document.getElementById('certificate');fetch('/api/verify/'+encodeURIComponent(location.pathname.split('/').pop())).then(r=>r.json()).then(d=>{if(!d.valid)throw new Error('Certificate not found');pdf.src=d.pdfUrl;pdf.style.display='block';}).catch(()=>{document.title='Certificate unavailable';});</script></html>`));
}

module.exports = setupCredentialVerification;
