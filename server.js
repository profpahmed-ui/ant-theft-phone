// Simple demo backend for anti-theft recovery (NOT production)
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const bodyParser = require('body-parser');
const { v4: uuidv4 } = require('uuid');
const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(bodyParser.json());
app.use(express.static('public'));

// In-memory stores (demo only)
const users = {}; // userId -> {email, devices: []}
const devices = {}; // deviceId -> {ownerId, name, lastLocation, enrolled, theftMode, pendingCommands: []}
const sessions = {}; // simple auth sessions (demo)

// Helpers
function ensureAuth(req, res, next){
  const token = req.headers['x-session'];
  if (!token || !sessions[token]) return res.status(401).json({error:'unauthenticated'});
  req.user = sessions[token];
  next();
}

// Auth-lite endpoints (demo: email -> OTP simulated)
app.post('/auth/request-otp', (req,res)=>{
  const {email} = req.body;
  if (!email) return res.status(400).json({error:'email required'});
  const userId = Object.keys(users).find(k=>users[k].email===email) || uuidv4();
  users[userId] = users[userId] || {email, devices:[]};
  const otp = '123456'; // demo: replace with real OTP flow
  // In production send email/SMS. Return demo token
  const demoToken = uuidv4();
  sessions[demoToken] = { userId };
  return res.json({ ok:true, demoToken, otpHint:'(demo OTP is 123456)' });
});

app.post('/auth/verify-otp', (req,res)=>{
  const {token, otp} = req.body;
  if (!sessions[token]) return res.status(400).json({error:'invalid token'});
  // demo: accept any otp if token exists
  const session = sessions[token];
  const sessionToken = uuidv4();
  sessions[sessionToken] = sessions[token];
  delete sessions[token];
  return res.json({ ok:true, sessionToken });
});

// Enroll device
app.post('/devices/enroll', ensureAuth, (req,res)=>{
  const {deviceName, deviceId} = req.body;
  if (!deviceId) return res.status(400).json({error:'deviceId required'});
  const id = deviceId;
  devices[id] = devices[id] || { ownerId: req.user.userId, name: deviceName||'My Device', enrolled:true, theftMode:false, lastLocation:null, pendingCommands:[] };
  users[req.user.userId].devices.push(id);
  return res.json({ ok:true, device: devices[id] });
});

// Get user's devices
app.get('/devices', ensureAuth, (req,res)=>{
  const user = users[req.user.userId];
  if (!user) return res.json({ devices: [] });
  const devs = (user.devices||[]).map(id=> ({ id, ...devices[id] }) );
  res.json({ devices: devs });
});

// Send a remote command to device (ring/lock/wipe/message)
app.post('/devices/:id/command', ensureAuth, (req,res)=>{
  const id = req.params.id;
  const cmd = req.body;
  if (!devices[id]) return res.status(404).json({error:'device not found'});
  // Require re-auth in production: here we just push
  const command = { id: uuidv4(), type: cmd.type, params: cmd.params||{}, ts: Date.now(), status:'queued' };
  devices[id].pendingCommands.push(command);
  // If device is connected via socket, emit command
  io.to(id).emit('command', command);
  // audit (in-memory)
  devices[id].lastAudit = devices[id].lastAudit||[];
  devices[id].lastAudit.push({event:'command_sent', command, by: req.user.userId});
  return res.json({ ok:true, command });
});

// Device reports location
app.post('/devices/:id/location', (req,res)=>{
  const id = req.params.id;
  const body = req.body;
  if (!devices[id]) return res.status(404).json({error:'device not found'});
  devices[id].lastLocation = { lat: body.lat, lon: body.lon, ts: Date.now(), extra: body.extra||{} };
  devices[id].lastAudit = devices[id].lastAudit||[];
  devices[id].lastAudit.push({event:'location_report', loc:devices[id].lastLocation});
  // notify owner via socket room
  io.to(devices[id].ownerId).emit('location-update', { id, loc: devices[id].lastLocation });
  return res.json({ ok:true });
});

// Socket.IO: device and owner connections
io.on('connection', socket => {
  console.log('socket connected', socket.id);
  socket.on('register-device', ({deviceId}) => {
    if (!devices[deviceId]) devices[deviceId] = { enrolled:false };
    devices[deviceId].socketId = socket.id;
    socket.join(deviceId);
    console.log('device registered', deviceId);
  });
  socket.on('register-owner', ({ownerId})=>{
    socket.join(ownerId);
  });
  socket.on('command-result', ({deviceId, commandId, result})=>{
    // update status
    const dev = devices[deviceId];
    if (!dev) return;
    const cmd = dev.pendingCommands && dev.pendingCommands.find(c=>c.id===commandId);
    if (cmd) cmd.status = result.ok ? 'done' : 'failed';
    io.to(dev.ownerId).emit('command-status', { deviceId, commandId, status:cmd.status });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, ()=> console.log('Server running on http://localhost:'+PORT));
