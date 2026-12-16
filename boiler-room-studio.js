import express from 'express';
import { access, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { promisify, TextDecoder } from 'node:util';
import { gunzip } from 'node:zlib';
import path from 'node:path';
import { startCadBackup } from './boiler-room-backup.js';

export const cadPath = '/admin/boiler-room-studio';
const originHeader = 'x-boiler-room-studio';
const maxBytes = 32 * 1024 * 1024;
const gzipType = 'application/gzip';
const maxCompressedBytes = 8 * 1024 * 1024;
const expandGzip = promisify(gunzip);
const utf8 = new TextDecoder('utf-8', { fatal: true });
const stateSql = `
 CREATE TABLE IF NOT EXISTS boiler_cad_workspace (
  id smallint PRIMARY KEY CHECK (id = 1),
  revision integer NOT NULL CHECK (revision > 0),
  archive jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
 )`;

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const records = (value, limit, check) => Array.isArray(value) && value.length <= limit &&
 value.every(row => object(row) && typeof row.id === 'string' && row.id.length > 0 && row.id.length <= 160 && check(row)) &&
 new Set(value.map(row => row.id)).size === value.length;
const project = row => typeof row.name === 'string' && row.name.length <= 1000 && object(row.room) &&
 Array.isArray(row.units) && Array.isArray(row.pipes) && Number.isFinite(row.updated);

function validArchive(archive) {
 return object(archive) && Number.isInteger(archive.schemaVersion) && archive.schemaVersion >= 1 &&
  records(archive.projects, 2000, project) &&
  records(archive.versions, 10000, row => typeof row.projectId === 'string' && object(row.project) && project(row.project)) &&
  records(archive.library, 10000, row => typeof row.name === 'string') &&
  records(archive.templates, 2000, row => typeof row.name === 'string' && object(row.project) && project(row.project)) &&
  (!archive.installerProfiles || records(archive.installerProfiles, 1000, row => typeof row.name === 'string')) &&
  (!archive.preferences || object(archive.preferences)) &&
  (!archive.active || archive.projects.some(row => row.id === archive.active));
}

function sameOrigin(req, canonicalOrigin) {
 if (req.get(originHeader) !== '1') return false;
 const scope = req.get('Sec-Fetch-Site');
 if (scope && scope !== 'same-origin') return false;
 const origin = req.get('Origin');
 if (!origin) return false;
 if (origin === canonicalOrigin) return true;
 // Local development over HTTP, using the actual listener host.
 const host = req.get('Host');
 return process.env.NODE_ENV !== 'production' && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host ?? '') &&
  origin === `http://${host}`;
}

export function boilerRoomStudio({ pool, requireAdmin, assetDirectory, canonicalOrigin }) {
 const router = express.Router();
 const index = path.join(assetDirectory, 'index.html');
 // The fingerprint identifies the immutable build entry, whose asset URLs contain content hashes.
 const buildFingerprint = readFile(index).then(bytes => createHash('sha256').update(bytes).digest('hex')).catch(() => undefined);
 const unavailable = res => res.status(503).json({error:'Редактор или серверное хранилище недоступны'});
 let schema;
 const ensureSchema = () => schema ??= pool.query(stateSql).catch(error => {
  schema = undefined;
  throw error;
 });

 startCadBackup({pool,ensureSchema});

 router.use(async (req, res, next) => {
  res.set({
   'Cache-Control':'private, no-store',
   'X-Robots-Tag':'noindex, nofollow, noarchive',
   'X-Content-Type-Options':'nosniff',
   'Referrer-Policy':'no-referrer',
   'Cross-Origin-Resource-Policy':'same-origin',
   'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; frame-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
  });
  const fingerprint = await buildFingerprint;
  if (fingerprint) res.set('X-Boiler-Room-Build',fingerprint);
  res.vary('Cookie');
  if (requireAdmin(req, res)) next();
 });

 router.get('/api/ready', async (_req, res) => {
  if (!pool) return unavailable(res);
  try { await access(index); } catch { return unavailable(res); }
  res.json({ready:true});
 });

 router.get('/api/workspace', async (req, res) => {
  if (!pool) return unavailable(res);
  await ensureSchema();
  const since=typeof req.query.revision==='string' && /^\d{1,10}$/.test(req.query.revision)?Number(req.query.revision):null;
  if(since!==null && since>2147483647)return res.status(400).json({error:'Некорректная версия'});
  const result = await pool.query('SELECT revision, CASE WHEN revision = $1 THEN NULL ELSE archive END AS archive, updated_at AS "updatedAt" FROM boiler_cad_workspace WHERE id = 1',[since]);
  return res.json(result.rows[0] ?? {revision:0, archive:null});
 });

 // The owner can browse a small server index even when this device cannot
 // synchronize the full archive. Both routes are GET-only and non-mutating.
 router.get('/api/workspace/projects', async (_req, res) => {
  if (!pool) return unavailable(res);
  await ensureSchema();
  const result=await pool.query(`
   SELECT item->>'id' AS id, item->>'name' AS name,
          (item->>'updated')::double precision AS updated,
          jsonb_array_length(item->'units') AS units
   FROM boiler_cad_workspace w
   CROSS JOIN LATERAL jsonb_array_elements(w.archive->'projects') AS j(item)
   WHERE w.id=1 ORDER BY updated DESC, id LIMIT 2000`);
  res.json({projects:result.rows});
 });
 router.get('/api/workspace/projects/:id', async (req, res) => {
  if (!pool) return unavailable(res);
  const id=req.params.id;
  if (!id||id.length>160) return res.status(400).json({error:'Некорректный проект'});
  await ensureSchema();
  const result=await pool.query(`
    SELECT item AS project FROM boiler_cad_workspace w
    CROSS JOIN LATERAL jsonb_array_elements(w.archive->'projects') AS j(item)
    WHERE w.id=1 AND item->>'id'=$1 LIMIT 1`,[id]);
  if(!result.rows.length)return res.status(404).json({error:'Проект не найден на сервере'});
  res.json(result.rows[0]);
 });

 const checkWrite = (req, res, next) => {
  if (!sameOrigin(req, canonicalOrigin)) return res.status(403).json({error:'Запись разрешена из редактора'});
  if (!req.is('application/json', gzipType)) return res.status(415).json({error:'Ожидается JSON или архив gzip'});
  if (!pool) return unavailable(res);
  next();
 };
 const decodeWorkspace = [express.json({limit:maxBytes, inflate:false}),
 express.raw({type:gzipType, limit:maxCompressedBytes, inflate:false}), async (req, res, next) => {
  let payload = req.body;
  if (req.is(gzipType)) {
   if (!Buffer.isBuffer(payload)) return res.status(400).json({error:'Некорректный архив gzip'});
   // Compress at the application layer, so a gateway sees the smaller binary
   // body. Authenticate and check origin before parsing; cap both byte counts.
   try {
    payload = JSON.parse(utf8.decode(await expandGzip(payload, {maxOutputLength:maxBytes})));
   } catch (error) {
    if (error.code === 'ERR_BUFFER_TOO_LARGE') throw Object.assign(error, {status:413});
    return res.status(400).json({error:'Некорректный архив gzip'});
   }
  }
  req.body = payload;
  next();
 }];

 router.put('/api/workspace', checkWrite, ...decodeWorkspace, async (req, res) => {
  const {revision, archive} = req.body ?? {};
  if (!Number.isSafeInteger(revision) || revision < 0 || revision > 2147483646 || !validArchive(archive)) {
   return res.status(400).json({error:'Некорректный архив или версия проекта'});
  }
  await ensureSchema();
  // Each branch compares and writes in a single statement. Two clients with the
  // same base revision cannot overwrite each other's changes.
  const result = revision === 0 ?
   await pool.query(`INSERT INTO boiler_cad_workspace(id, revision, archive) VALUES(1, 1, $1::jsonb)
    ON CONFLICT(id) DO NOTHING RETURNING revision, updated_at AS "updatedAt"`, [JSON.stringify(archive)]) :
   await pool.query(`UPDATE boiler_cad_workspace SET archive = $1::jsonb, revision = revision + 1, updated_at = now()
    WHERE id = 1 AND revision = $2 RETURNING revision, updated_at AS "updatedAt"`, [JSON.stringify(archive), revision]);
  if (!result.rows.length) return res.status(409).json({error:'Архив изменился на другом устройстве'});
  res.json(result.rows[0]);
 });

 // These operations can only append one ID, or update the one project in a
 // known workspace revision. No client archive or history is accepted here.
 router.post('/api/workspace/projects', checkWrite, ...decodeWorkspace, async (req,res) => {
  const candidate=req.body?.project;
  if (!records([candidate],1,project) || !candidate.name.trim()) return res.status(400).json({error:'Некорректный проект'});
  await ensureSchema();
  const result=await pool.query(`
   UPDATE boiler_cad_workspace
   SET archive = jsonb_set(archive, '{projects}', (archive->'projects') || jsonb_build_array($1::jsonb)),
       revision = revision + 1, updated_at = now()
   WHERE id=1 AND revision < 2147483647 AND jsonb_array_length(archive->'projects') < 2000
     AND NOT ((archive->'projects') @> jsonb_build_array(jsonb_build_object('id',$2::text)))
   RETURNING revision, updated_at AS "updatedAt"`,[JSON.stringify(candidate),candidate.id]);
  if (result.rows.length) return res.status(201).json({...result.rows[0],projectId:candidate.id});
  // A retry after a lost response must not create another copy.
  const prior=await pool.query(`
   SELECT revision, updated_at AS "updatedAt" FROM boiler_cad_workspace
   WHERE id=1 AND EXISTS (SELECT 1 FROM jsonb_array_elements(archive->'projects') AS j(item) WHERE item = $1::jsonb)`,[JSON.stringify(candidate)]);
  if (prior.rows.length) return res.json({...prior.rows[0],projectId:candidate.id});
  return res.status(409).json({error:'Копия не создана: такой идентификатор уже занят или архив заполнен'});
 });

 router.put('/api/workspace/projects/:id', checkWrite, ...decodeWorkspace, async (req,res) => {
  const {revision,project:candidate}=req.body??{};
  if (!Number.isSafeInteger(revision)||revision<1||revision>2147483646||
      !records([candidate],1,project)||candidate.id!==req.params.id||!candidate.name.trim())
    return res.status(400).json({error:'Некорректный проект или номер версии'});
  await ensureSchema();
  const result=await pool.query(`
   UPDATE boiler_cad_workspace w
   SET archive=jsonb_set(w.archive, ARRAY['projects', (
     SELECT (n-1)::text FROM jsonb_array_elements(w.archive->'projects') WITH ORDINALITY AS j(item,n)
     WHERE item->>'id'=$2
   )], $1::jsonb), revision=w.revision+1, updated_at=now()
   WHERE w.id=1 AND w.revision=$3
     AND (w.archive->'projects') @> jsonb_build_array(jsonb_build_object('id',$2::text))
   RETURNING revision, updated_at AS "updatedAt"`,[JSON.stringify(candidate),candidate.id,revision]);
  if (!result.rows.length) return res.status(409).json({error:'Версия изменилась: повторите проверку проекта'});
  return res.json({...result.rows[0],projectId:candidate.id});
 });

 router.use('/assets', express.static(path.join(assetDirectory, 'assets'), {index:false, fallthrough:false, cacheControl:false, etag:false, lastModified:false}));
 router.get(['/icon.png','/icon-large.png'], (req,res,next) => {
  res.sendFile(path.join(assetDirectory, req.path.slice(1)), {cacheControl:false, lastModified:false}, error => {if(error) next(error);});
 });
 router.get('/downloads/boiler-room-studio.zip', (_req,res,next) => {
  res.download(path.join(assetDirectory,'boiler-room-studio.zip'), 'BOILER-ROOM-STUDIO-CAD.zip', {cacheControl:false,lastModified:false}, error => {if(error) next(error);});
 });
 router.get('/', async (req, res, next) => {
  if (req.originalUrl.split('?')[0] === cadPath) return res.redirect(308, cadPath+'/');
  try { await access(index); } catch { return unavailable(res); }
  res.sendFile(index, {cacheControl:false,lastModified:false}, error => {if(error) next(error);});
 });
 router.use((_req,res) => res.status(404).json({error:'Ресурс редактора не найден'}));
 router.use((error,_req,res,next) => {
  if (res.headersSent) return next(error);
  if (error.status === 413) return res.status(413).json({error:'Архив превышает допустимый размер'});
  if (error.status === 415) return res.status(415).json({error:'Неподдерживаемая кодировка запроса'});
  if (error.status === 400) return res.status(400).json({error:'Некорректный запрос'});
  if (error.status === 404 || error.code === 'ENOENT') return res.status(404).json({error:'Ресурс редактора не найден'});
  console.error('Boiler room studio failure', error.code || error.name);
  return unavailable(res);
 });
 return router;
}
