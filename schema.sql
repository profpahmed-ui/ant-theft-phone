-- Simple SQL schema (for reference)
CREATE TABLE users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT now()
);
CREATE TABLE devices (
  id UUID PRIMARY KEY,
  owner_id UUID REFERENCES users(id),
  name TEXT,
  enrolled BOOLEAN,
  theft_mode BOOLEAN DEFAULT false,
  last_lat DOUBLE PRECISION,
  last_lon DOUBLE PRECISION,
  last_seen TIMESTAMP
);
CREATE TABLE commands (
  id UUID PRIMARY KEY,
  device_id UUID REFERENCES devices(id),
  type TEXT,
  params JSONB,
  status TEXT,
  created_at TIMESTAMP DEFAULT now()
);
