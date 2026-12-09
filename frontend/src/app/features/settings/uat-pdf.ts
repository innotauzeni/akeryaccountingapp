/** The acceptance report: cover, summary, results by area, open problems and signatures. */
export interface UatSession {
  id: number; name: string; version: string | null; preparedBy: string | null; status: string; createdOn: string;
  clientSignatory: string | null; supplierSignatory: string | null; signedOn: string | null; remarks: string | null;
}
export interface UatCase {
  id: number; code: string; module: string; title: string; steps: string | null; expected: string;
  result: 'UNTESTED' | 'PASS' | 'FAIL' | 'NA'; comment: string | null; tester: string | null;
}

export const RESULTS = { UNTESTED: 'Not tested', PASS: 'Pass', FAIL: 'Fail', NA: 'Not applicable' } as const;
const NAVY: [number, number, number] = [11, 42, 102];
const COLOURS: Record<string, [number, number, number]> = {
  Pass: [4, 120, 87], Fail: [185, 28, 28], 'Not tested': [180, 83, 9], 'Not applicable': [100, 116, 139],
};

/** Any picture the browser can show, redrawn as a PNG the PDF can hold. */
async function picture(src: string): Promise<{ data: string; ratio: number } | null> {
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
  } catch {
    return null;
  }
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 800 / image.naturalWidth);
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { data: canvas.toDataURL('image/png'), ratio: canvas.width / canvas.height };
}

export async function uatPdf(session: UatSession, cases: UatCase[], client: string, clientLogo?: string): Promise<void> {
  const [{ jsPDF }, { default: autoTable }, theirs, ours] = await Promise.all([
    import('jspdf'), import('jspdf-autotable'), clientLogo ? picture(clientLogo) : null, picture('logo-full.png'),
  ]);
  const doc = new jsPDF();
  const width = doc.internal.pageSize.getWidth(), height = doc.internal.pageSize.getHeight();
  const place = (logo: { data: string; ratio: number } | null, x: number, right: boolean) => {
    if (!logo) return;
    const w = Math.min(60, 26 * logo.ratio), h = w / logo.ratio;
    doc.addImage(logo.data, 'PNG', right ? x - w : x, 18, w, h);
  };
  place(theirs, 16, false);
  place(ours, width - 16, true);

  doc.setFillColor(...NAVY).rect(0, 62, width, 52, 'F');
  doc.setTextColor(255).setFont('helvetica', 'bold').setFontSize(24).text('User Acceptance Testing', 16, 82);
  doc.setFontSize(14).setFont('helvetica', 'normal').text(doc.splitTextToSize(client, width - 32)[0], 16, 94);
  doc.setFontSize(11).text(`${session.name}${session.version ? ' · version ' + session.version : ''}`, 16, 104);

  const count = (r: UatCase['result']) => cases.filter(c => c.result === r).length;
  autoTable(doc, {
    startY: 124, theme: 'plain', styles: { fontSize: 10, cellPadding: 1.5 }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 45 } },
    body: [
      ['Client', client], ['Prepared by', session.preparedBy ?? ''], ['Started', session.createdOn],
      ['Signed off', session.signedOn ?? 'Not yet signed'],
    ],
  });
  const after = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  autoTable(doc, {
    startY: after() + 8, head: [['Tests', 'Passed', 'Failed', 'Not applicable', 'Not tested']],
    body: [[cases.length, count('PASS'), count('FAIL'), count('NA'), count('UNTESTED')]],
    styles: { fontSize: 13, halign: 'center', cellPadding: 4 }, headStyles: { fillColor: NAVY, fontSize: 9 },
  });

  const coloured = (column: number) => (data: any) => {
    const colour = COLOURS[data.cell.raw as string];
    if (data.section === 'body' && data.column.index === column && colour) {
      data.cell.styles.textColor = colour;
      data.cell.styles.fontStyle = 'bold';
    }
  };
  const heading = (text: string, y: number) => {
    if (y > height - 45) {
      doc.addPage();
      y = 18;
    }
    doc.setTextColor(...NAVY).setFont('helvetica', 'bold').setFontSize(13).text(text, 14, y);
    return y + 3;
  };

  doc.addPage();
  let y = 18;
  for (const module of [...new Set(cases.map(c => c.module))]) {
    autoTable(doc, {
      startY: heading(module, y), head: [['No.', 'Test', 'Expected result', 'Result', 'Comment']],
      body: cases.filter(c => c.module === module).map(c => [c.code, c.steps ? `${c.title}\n${c.steps}` : c.title, c.expected, RESULTS[c.result], c.comment ?? '']),
      styles: { fontSize: 8, cellPadding: 1.8, valign: 'top' }, headStyles: { fillColor: NAVY },
      columnStyles: { 0: { cellWidth: 16 }, 1: { cellWidth: 55 }, 2: { cellWidth: 48 }, 3: { cellWidth: 22 } },
      didParseCell: coloured(3),
    });
    y = after() + 10;
  }

  const open = cases.filter(c => c.result === 'FAIL' || c.result === 'UNTESTED');
  autoTable(doc, {
    startY: heading('Open problems', y), head: [['No.', 'Test', 'State', 'What happened']],
    body: open.length ? open.map(c => [c.code, c.title, RESULTS[c.result], c.comment ?? '']) : [['', 'None. Every test passed or does not apply.', '', '']],
    styles: { fontSize: 8, cellPadding: 1.8 }, headStyles: { fillColor: NAVY }, didParseCell: coloured(2),
  });

  // The heading, statement and both signatures stay on one page.
  let top = after() + 12;
  if (top > height - 100) {
    doc.addPage();
    top = 20;
  }
  y = heading('Sign-off', top) + 4;
  doc.setTextColor(30).setFont('helvetica', 'normal').setFontSize(10);
  const statement = `We have tested the system as recorded above. We accept it for use${open.length ? ', and the open problems listed are to be put right' : ''}.`;
  const lines = doc.splitTextToSize(session.remarks ? `${statement}\n\nRemarks: ${session.remarks}` : statement, width - 28);
  doc.text(lines, 14, y);
  y += lines.length * 5 + 10;
  for (const [role, name] of [[`For ${client}`, session.clientSignatory], [`For ${session.preparedBy || 'the supplier'}`, session.supplierSignatory]]) {
    doc.setFont('helvetica', 'bold').text(String(role), 14, y);
    doc.setFont('helvetica', 'normal').text(`Name: ${name ?? ''}`, 14, y + 9);
    doc.text('Signature: ______________________________', 14, y + 19);
    doc.text('Date: ________________', 135, y + 19);
    y += 32;
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(8).setTextColor(120).text(`${client} · User Acceptance Testing`, 14, height - 7);
    doc.text(`Page ${p} of ${pages}`, width - 14, height - 7, { align: 'right' });
  }
  doc.save(`UAT-${client.replace(/[^\w]+/g, '-')}-${session.id}.pdf`);
}
