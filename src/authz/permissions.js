// Who may use Hive: the owner and admins. Everyone else gets a plain 404 from
// the page, the API and the live connection, as before.
//
// req.access ({ role }) is filled in for every request by src/users.js from
// the users table, so a role change takes effect on the next request.
"use strict";

const { getSessionUser } = require("../middleware/auth");

const ROLES = ["user", "admin", "owner"];

function accessOf(subject) {
  if (!subject) return null;
  if (subject.access !== undefined || subject.session !== undefined) {
    if (subject.access) return subject.access;
    const u = getSessionUser(subject);
    return u ? { role: u.role || "user" } : null;
  }
  if (subject.role) return { role: subject.role };
  return null;
}

function mayUseHive(subject) {
  const a = accessOf(subject);
  return !!a && (a.role === "owner" || a.role === "admin");
}

module.exports = { ROLES, accessOf, mayUseHive };
