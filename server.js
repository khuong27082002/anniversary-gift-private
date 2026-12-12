const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);
const ROOT = __dirname;
const PUBLIC_FILES = new Set(["index.html", "login.html", "login.js", "style.css", "app.js"]);
const DATA_DIR = path.join(ROOT, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const DATA_FILE = path.join(DATA_DIR, "site.json");
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const sessions = new Map();
const loginAttempts = new Map();
const imageTypes = new Map([["image/jpeg", ".jpg"], ["image/png", ".png"], ["image/webp", ".webp"], ["image/gif", ".gif"], ["image/avif", ".avif"]]);
const audioTypes = new Map([["audio/mpeg", ".mp3"], ["audio/mp4", ".m4a"], ["audio/x-m4a", ".m4a"], ["audio/wav", ".wav"], ["audio/x-wav", ".wav"], ["audio/ogg", ".ogg"], ["audio/webm", ".webm"], ["audio/aac", ".aac"]]);
const mimeTypes = new Map([[".html", "text/html; charset=utf-8"], [".js", "text/javascript; charset=utf-8"], [".css", "text/css; charset=utf-8"], [".jpg", "image/jpeg"], [".png", "image/png"], [".webp", "image/webp"], [".gif", "image/gif"], [".avif", "image/avif"], [".mp3", "audio/mpeg"], [".m4a", "audio/mp4"], [".wav", "audio/wav"], [".ogg", "audio/ogg"], [".webm", "audio/webm"], [".aac", "audio/aac"]]);

function loadEnvFile() {
  const filename = path.join(ROOT, ".env");
  if (!fs.existsSync(filename)) return;
  for (const line of fs.readFileSync(filename, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || Object.hasOwn(process.env, match[1])) continue;
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted);
    process.env[match[1]] = value;
  }
}

loadEnvFile();
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
if (ADMIN_PASSWORD.length < 14 || ADMIN_PASSWORD === "replace-with-a-long-unique-password") {
  console.error("Set ADMIN_PASSWORD in .env to a unique password with at least 14 characters before starting the server.");
  process.exit(1);
}
const passwordSalt = crypto.randomBytes(16);
let passwordHash;
let siteData = { settings: {}, photos: [] };
let writeQueue = Promise.resolve();

function securityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net data:; script-src 'self' https://cdn.jsdelivr.net; connect-src 'self'; media-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
}

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  response.end(JSON.stringify(value));
}

function sendText(response, status, value) {
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  response.end(value);
}

function getSession(request) {
  const cookie = request.headers.cookie || "";
  const match = cookie.match(/(?:^|;\s*)sid=([a-f0-9]+)/);
  if (!match) return null;
  const session = sessions.get(match[1]);
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(match[1]);
    return null;
  }
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  return { id: match[1], ...session };
}

function isSameOrigin(request) {
  if (!request.headers.origin || !request.headers.host) return false;
  try { return new URL(request.headers.origin).host === request.headers.host; } catch { return false; }
}

function sessionCookie(request, value, maxAge) {
  const secure = process.env.NODE_ENV === "production" || request.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  return `sid=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

async function readBody(request, limit) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > limit) {
      const error = new Error("Request body too large");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(request, limit = 64 * 1024) {
  const body = await readBody(request, limit);
  try { return JSON.parse(body.toString("utf8")); } catch {
    const error = new Error("Invalid JSON body");
    error.status = 400;
    throw error;
  }
}

async function persistData() {
  writeQueue = writeQueue.then(async () => {
    const temporaryFile = `${DATA_FILE}.tmp`;
    await fs.promises.writeFile(temporaryFile, JSON.stringify(siteData, null, 2), { mode: 0o600 });
    await fs.promises.rename(temporaryFile, DATA_FILE);
  });
  return writeQueue;
}

function publicSettings() {
  const { startDate = "", letter = "", signature = "", songName = "", coverUrl = "", audioFile = "" } = siteData.settings;
  return { startDate, letter, signature, songName, coverUrl, audioUrl: audioFile ? `/uploads/${encodeURIComponent(audioFile)}` : "" };
}

function publicPhotos() {
  return siteData.photos.map(({ id, name, caption, filename }) => ({ id, name, caption, url: `/uploads/${encodeURIComponent(filename)}` }));
}

async function serveFile(response, filename, noStore = false) {
  try {
    const content = await fs.promises.readFile(filename);
    const extension = path.extname(filename).toLowerCase();
    response.writeHead(200, {
      "Content-Type": mimeTypes.get(extension) || "application/octet-stream",
      "Cache-Control": noStore || [".html", ".css", ".js"].includes(extension) ? "no-store" : "public, max-age=300"
    });
    response.end(content);
  } catch {
    sendText(response, 404, "Not found");
  }
}

function rateLimit(request) {
  const now = Date.now();
  const address = request.socket.remoteAddress || "unknown";
  const attempts = (loginAttempts.get(address) || []).filter((time) => now - time < 15 * 60 * 1000);
  if (attempts.length >= 5) {
    loginAttempts.set(address, attempts);
    return false;
  }
  attempts.push(now);
  loginAttempts.set(address, attempts);
  if (loginAttempts.size > 5000) {
    for (const [key, values] of loginAttempts) {
      if (!values.some((time) => now - time < 15 * 60 * 1000)) loginAttempts.delete(key);
    }
  }
  return true;
}

function isValidString(value, maxLength) {
  return typeof value === "string" && value.length <= maxLength;
}

async function handleApi(request, response, url) {
  const pathname = url.pathname;
  const method = request.method;

  if (pathname === "/api/admin/session" && method === "GET") {
    const session = getSession(request);
    return sendJson(response, 200, { authenticated: Boolean(session), username: session ? ADMIN_USERNAME : "" });
  }

  if (pathname === "/api/admin/login" && method === "POST") {
    if (!isSameOrigin(request)) return sendJson(response, 403, { error: "Invalid request origin" });
    if (!rateLimit(request)) return sendJson(response, 429, { error: "Too many login attempts. Try again later." });
    const credentials = await readJson(request, 4096);
    const username = typeof credentials.username === "string" ? credentials.username : "";
    const password = typeof credentials.password === "string" ? credentials.password : "";
    const candidateHash = await scrypt(password, passwordSalt, 64);
    const usernameMatches = username === ADMIN_USERNAME;
    const passwordMatches = crypto.timingSafeEqual(candidateHash, passwordHash);
    if (!usernameMatches || !passwordMatches) return sendJson(response, 401, { error: "Tên đăng nhập hoặc mật khẩu chưa đúng." });
    const id = crypto.randomBytes(32).toString("hex");
    sessions.set(id, { expiresAt: Date.now() + SESSION_TTL_MS });
    return sendJson(response, 200, { authenticated: true }, { "Set-Cookie": sessionCookie(request, id, SESSION_TTL_MS / 1000) });
  }

  if (pathname.startsWith("/api/admin/") && method !== "GET" && !isSameOrigin(request)) {
    return sendJson(response, 403, { error: "Invalid request origin" });
  }

  if (pathname.startsWith("/api/admin/") && !getSession(request)) {
    return sendJson(response, 401, { error: "Admin sign-in required" });
  }

  if (pathname === "/api/admin/logout" && method === "POST") {
    const session = getSession(request);
    if (session) sessions.delete(session.id);
    return sendJson(response, 200, { authenticated: false }, { "Set-Cookie": sessionCookie(request, "", 0) });
  }

  if (pathname === "/api/admin/settings" && method === "GET") {
    return sendJson(response, 200, siteData.settings);
  }

  if (pathname === "/api/admin/settings" && method === "POST") {
    const value = await readJson(request);
    const fields = ["startDate", "letter", "signature", "songName", "coverUrl"];
    const limits = { startDate: 10, letter: 3000, signature: 40, songName: 80, coverUrl: 1000 };
    for (const field of fields) {
      if (!isValidString(value[field] ?? "", limits[field])) return sendJson(response, 400, { error: `Invalid ${field}` });
    }
    if (value.startDate && !/^\d{4}-\d{2}-\d{2}$/.test(value.startDate)) return sendJson(response, 400, { error: "Invalid startDate" });
    if (value.coverUrl) {
      try {
        if (!["http:", "https:"].includes(new URL(value.coverUrl).protocol)) throw new Error();
      } catch { return sendJson(response, 400, { error: "Cover image must use an http or https URL" }); }
    }
    siteData.settings = { ...siteData.settings, ...Object.fromEntries(fields.map((field) => [field, value[field] || ""])) };
    await persistData();
    return sendJson(response, 200, { saved: true });
  }

  if (pathname === "/api/admin/photos" && method === "POST") {
    const contentType = (request.headers["content-type"] || "").split(";")[0].toLowerCase();
    const extension = imageTypes.get(contentType);
    if (!extension) return sendJson(response, 415, { error: "Use a JPEG, PNG, WebP, GIF, or AVIF image." });
    const body = await readBody(request, 12 * 1024 * 1024);
    if (!body.length) return sendJson(response, 400, { error: "Empty image" });
    const filename = `${crypto.randomUUID()}${extension}`;
    await fs.promises.writeFile(path.join(UPLOAD_DIR, filename), body, { flag: "wx", mode: 0o600 });
    let name = request.headers["x-file-name"] || "photo";
    try { name = decodeURIComponent(name); } catch { name = "photo"; }
    name = path.basename(name.replace(/[\\/]/g, "_")).slice(0, 100) || "photo";
    siteData.photos.push({ id: crypto.randomUUID(), filename, name, caption: name.replace(/\.[^.]+$/, "") });
    await persistData();
    return sendJson(response, 201, { saved: true });
  }

  const photoMatch = pathname.match(/^\/api\/admin\/photos\/([a-f0-9-]+)$/);
  if (photoMatch && method === "DELETE") {
    const index = siteData.photos.findIndex((photo) => photo.id === photoMatch[1]);
    if (index < 0) return sendJson(response, 404, { error: "Photo not found" });
    const [photo] = siteData.photos.splice(index, 1);
    await fs.promises.rm(path.join(UPLOAD_DIR, photo.filename), { force: true });
    await persistData();
    return sendJson(response, 200, { deleted: true });
  }

  if (pathname === "/api/admin/audio" && method === "POST") {
    const contentType = (request.headers["content-type"] || "").split(";")[0].toLowerCase();
    const extension = audioTypes.get(contentType);
    if (!extension) return sendJson(response, 415, { error: "Use an MP3, M4A, WAV, OGG, WebM, or AAC audio file." });
    const body = await readBody(request, 50 * 1024 * 1024);
    if (!body.length) return sendJson(response, 400, { error: "Empty audio file" });
    const filename = `${crypto.randomUUID()}${extension}`;
    await fs.promises.writeFile(path.join(UPLOAD_DIR, filename), body, { flag: "wx", mode: 0o600 });
    const previousFile = siteData.settings.audioFile;
    siteData.settings.audioFile = filename;
    siteData.settings.audioName = request.headers["x-file-name"] ? decodeURIComponent(request.headers["x-file-name"]).slice(0, 120) : filename;
    await persistData();
    if (previousFile) await fs.promises.rm(path.join(UPLOAD_DIR, path.basename(previousFile)), { force: true });
    return sendJson(response, 201, { saved: true, name: siteData.settings.audioName });
  }

  if (pathname === "/api/admin/audio" && method === "DELETE") {
    const previousFile = siteData.settings.audioFile;
    siteData.settings.audioFile = "";
    siteData.settings.audioName = "";
    await persistData();
    if (previousFile) await fs.promises.rm(path.join(UPLOAD_DIR, path.basename(previousFile)), { force: true });
    return sendJson(response, 200, { deleted: true });
  }

  return sendJson(response, 404, { error: "API route not found" });
}

async function handleRequest(request, response) {
  securityHeaders(response);
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === "/api/public-content" && request.method === "GET") {
    return sendJson(response, 200, { settings: publicSettings() });
  }
  if (pathname === "/api/photos" && request.method === "GET") return sendJson(response, 200, publicPhotos());
  if (pathname.startsWith("/api/")) return handleApi(request, response, url);

  if (pathname === "/admin" || pathname === "/admin.html") {
    const filename = path.join(ROOT, getSession(request) ? "admin.html" : "login.html");
    return serveFile(response, filename, true);
  }
  if (pathname === "/login") return serveFile(response, path.join(ROOT, "login.html"), true);
  if (pathname === "/admin.js" && !getSession(request)) return sendText(response, 404, "Not found");
  if (pathname === "/admin.js") return serveFile(response, path.join(ROOT, "admin.js"), true);
  if (pathname === "/login" && getSession(request)) {
    response.writeHead(302, { Location: "/admin", "Cache-Control": "no-store" });
    return response.end();
  }
  if (pathname.startsWith("/uploads/")) {
    const filename = path.basename(pathname.slice("/uploads/".length));
    if (!/^[a-f0-9-]+\.(?:jpg|png|webp|gif|avif|mp3|m4a|wav|ogg|webm|aac)$/.test(filename)) return sendText(response, 404, "Not found");
    return serveFile(response, path.join(UPLOAD_DIR, filename));
  }

  const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
  if (!PUBLIC_FILES.has(relativePath)) return sendText(response, 404, "Not found");
  const filename = path.resolve(ROOT, relativePath);
  return serveFile(response, filename, pathname.endsWith(".html"));
}

async function start() {
  await fs.promises.mkdir(UPLOAD_DIR, { recursive: true });
  try {
    siteData = JSON.parse(await fs.promises.readFile(DATA_FILE, "utf8"));
    if (!siteData.settings || !Array.isArray(siteData.photos)) throw new Error("Invalid site data");
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Could not read site data; starting with empty content.", error);
    siteData = { settings: {}, photos: [] };
    await persistData();
  }
  passwordHash = await scrypt(ADMIN_PASSWORD, passwordSalt, 64);
  const server = http.createServer((request, response) => {
    handleRequest(request, response).catch((error) => {
      console.error(error);
      if (!response.headersSent) sendJson(response, error.status || 500, { error: error.status ? error.message : "Server error" });
      else response.destroy();
    });
  });
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || "0.0.0.0";
  server.listen(port, host, () => console.log(`Anniversary site running at http://localhost:${port}`));
}

start().catch((error) => {
  console.error("Could not start server.", error);
  process.exit(1);
});