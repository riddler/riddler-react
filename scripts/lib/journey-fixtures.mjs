// The checks a recorded answer passes before it is written as a fixture, and
// the one thing the recording script reads out of the reference embedder's
// session cookie. They live here, apart from the script, so the suite runs
// the same checks over every committed fixture that the script ran over each
// answer before writing it.
//
// A fixture is public text. It holds the response body only - never a header,
// never a cookie - and three checks stand between an answer and the file:
//
//   - `strayValues` finds any string the caller names inside the body: the
//     session cookie, a visitor's session id, and every value the script
//     typed into a secret question. A fixture that would carry one is not
//     written.
//   - `heldSecrets` finds a secret question that carries a value or a default
//     at any depth of a group or a row: riddler never sends one, and a fixture
//     that shows one is a defect in the answer, not something to keep.
//   - `headerKeys` finds an object key that names a header or a credential.
//
// This is development tooling: it is not in the package's `files` list and
// never ships.

// The keys no answer carries and no fixture may hold, compared without case.
const HEADER_KEYS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "headers",
  "token",
  "access_token",
  "refresh_token",
  "secret",
]);

function walk(value, path, visit) {
  visit(value, path);
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      walk(item, `${path}[${index}]`, visit);
    });
  } else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) walk(item, `${path}.${key}`, visit);
  }
}

/**
 * The paths in `body` of every string that contains one of `forbidden`, and
 * of every object key that does. An empty string in `forbidden` is ignored.
 */
export function strayValues(body, forbidden) {
  const needles = forbidden.filter((needle) => typeof needle === "string" && needle !== "");
  const found = [];
  walk(body, "$", (value, path) => {
    if (typeof value === "string" && needles.some((needle) => value.includes(needle))) {
      found.push(path);
    }
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      for (const key of Object.keys(value)) {
        if (needles.some((needle) => key.includes(needle))) found.push(`${path}.${key}`);
      }
    }
  });
  return found;
}

/** The paths in `body` of every secret question that carries a value or a default. */
export function heldSecrets(body) {
  const found = [];
  walk(body, "$", (value, path) => {
    if (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      value.type === "secret_question" &&
      ("value" in value || "default" in value)
    ) {
      found.push(path);
    }
  });
  return found;
}

/** The paths in `body` of every object key that names a header or a credential. */
export function headerKeys(body) {
  const found = [];
  walk(body, "$", (value, path) => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      for (const key of Object.keys(value)) {
        if (HEADER_KEYS.has(key.toLowerCase())) found.push(`${path}.${key}`);
      }
    }
  });
  return found;
}

/** Everything the three checks find in `body`, as one list of sentences. */
export function fixtureProblems(body, forbidden) {
  return [
    ...strayValues(body, forbidden).map((path) => `${path} holds a value the recording used`),
    ...heldSecrets(body).map((path) => `${path} is a secret question carrying a value`),
    ...headerKeys(body).map((path) => `${path} names a header or a credential`),
  ];
}

// Erlang's external term format, as far as a Plug session holds it: a map of
// binaries, atoms and small integers. Anything else is refused.
function decodeTerm(bytes, at) {
  const tag = bytes[at];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  switch (tag) {
    case 116: {
      // MAP_EXT
      const arity = view.getUint32(at + 1);
      let offset = at + 5;
      const map = {};
      for (let i = 0; i < arity; i++) {
        const key = decodeTerm(bytes, offset);
        const value = decodeTerm(bytes, key.next);
        map[String(key.value)] = value.value;
        offset = value.next;
      }
      return { value: map, next: offset };
    }
    case 109: {
      // BINARY_EXT
      const length = view.getUint32(at + 1);
      const start = at + 5;
      return {
        value: new TextDecoder().decode(bytes.subarray(start, start + length)),
        next: start + length,
      };
    }
    case 119: {
      // SMALL_ATOM_UTF8_EXT
      const length = bytes[at + 1] ?? 0;
      const start = at + 2;
      return {
        value: new TextDecoder().decode(bytes.subarray(start, start + length)),
        next: start + length,
      };
    }
    case 118:
    case 100: {
      // ATOM_UTF8_EXT, ATOM_EXT
      const length = view.getUint16(at + 1);
      const start = at + 3;
      return {
        value: new TextDecoder().decode(bytes.subarray(start, start + length)),
        next: start + length,
      };
    }
    case 97:
      // SMALL_INTEGER_EXT
      return { value: bytes[at + 1], next: at + 2 };
    case 98:
      // INTEGER_EXT
      return { value: view.getInt32(at + 1), next: at + 5 };
    default:
      throw new Error(`a session term of tag ${tag} is not read here`);
  }
}

/**
 * The value under `key` in a Plug session cookie signed and not encrypted
 * (`<protected>.<payload>.<signature>`), or undefined. The signature is not
 * checked: the cookie is the recording's own, read to learn the session id
 * the embedder minted for it, which a patron scope names.
 */
export function sessionValue(cookieValue, key) {
  const payload = cookieValue.split(".")[1];
  if (payload === undefined) return undefined;
  const bytes = new Uint8Array(Buffer.from(payload, "base64url"));
  if (bytes[0] !== 131) throw new Error("the session is not in the external term format");
  const { value } = decodeTerm(bytes, 1);
  const found = value?.[key];
  return typeof found === "string" ? found : undefined;
}
