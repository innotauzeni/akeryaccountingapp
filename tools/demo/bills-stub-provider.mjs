// A stand-in for a bill-payment vending provider, for demonstrations and tests when the real one is not to be used. It speaks the same messages:
// HTTP Basic, POST /vend with processing code 310000 (check an account) or U50000 (buy), GET /products/merchant/{merchant}.
// Special account numbers: 99999 is declined (insufficient funds), 00000 is not found, NOANSWER never answers.
//
//   node tools/demo/bills-stub-provider.mjs --port 9199 --user till01 --password demo-password
import http from 'node:http';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const port = +arg('port', '9199'), user = arg('user', 'till01'), pass = arg('password', 'demo-password');
const expected = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
let count = 0;
const digits = n => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
http.createServer((req, res) => {
  let data = '';
  req.on('data', c => (data += c));
  req.on('end', () => {
    if (req.headers.authorization !== expected) { res.writeHead(401); res.end('{}'); return; }
    if (req.method === 'GET' && req.url.startsWith('/products/merchant/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"responseCode":"00","products":[]}'); return; }
    const b = JSON.parse(data || '{}');
    const reply = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ vendorReference: b.vendorReference, transactionReference: 'DEMO' + ++count, ...o })); };
    if (b.utilityAccount === 'NOANSWER') { req.socket.destroy(); return; }
    if (b.processingCode === '310000') {
      b.utilityAccount === '00000' ? reply({ responseCode: '25', narrative: 'Account not found' })
        : reply({ responseCode: '00', customerData: b.merchantName === 'DSTV' ? 'T MOYO' : b.merchantName === 'NYARADZO' ? 'MRS S NCUBE' : 'MR J DUBE', arrears: '0.00' });
      return;
    }
    if (b.utilityAccount === '99999') { reply({ responseCode: '51' }); return; }
    if (b.merchantName === 'ZETDC') { const kwh = (b.transactionAmount / 100 / 0.2).toFixed(1); reply({ responseCode: '00', token: `${digits(20)}|${kwh}|0.20|REC${digits(6)}` }); return; }
    if (b.sourceMobile) { reply({ responseCode: '00', initialBalance: '1.20', finalBalance: (1.2 + b.transactionAmount / 100).toFixed(2) }); return; }
    reply({ responseCode: '00' });
  });
}).listen(port, () => console.log(`Stand-in provider on http://localhost:${port}/vend (user ${user})`));
