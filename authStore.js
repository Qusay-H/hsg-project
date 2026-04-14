const crypto = require("crypto");

const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || "admin").trim();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const ADMIN_DISPLAY_NAME = process.env.ADMIN_DISPLAY_NAME || "المدير";

function isAuthConfigured() {
  return Boolean(ADMIN_PASSWORD);
}

const sessions = new Map();

function findUser(username, password) {
  if (!isAuthConfigured()) {
    return null;
  }

  if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
    return {
      username: ADMIN_USERNAME,
      role: "admin",
      displayName: ADMIN_DISPLAY_NAME
    };
  }

  return null;
}

function createSession(user) {
  const token = crypto.randomBytes(24).toString("hex");
  sessions.set(token, {
    username: user.username,
    role: user.role,
    displayName: user.displayName,
    createdAt: new Date().toISOString()
  });
  return token;
}

function getSession(token) {
  return sessions.get(token) || null;
}

function removeSession(token) {
  sessions.delete(token);
}

module.exports = {
  isAuthConfigured,
  findUser,
  createSession,
  getSession,
  removeSession
};
