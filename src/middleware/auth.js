// The signed-in person, from the session (set by src/users.js at sign-in).
"use strict";

function getSessionUser(req) {
  return req?.session?.user || null;
}

module.exports = { getSessionUser };
