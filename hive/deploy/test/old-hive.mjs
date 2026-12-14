// The old Hive, as far as the dry run cares: answers everything with {"old":true}.
import { createServer } from 'node:http';
createServer((_q, r) => { r.setHeader('content-type', 'application/json'); r.end('{"old":true}'); }).listen(3000, '127.0.0.1');
