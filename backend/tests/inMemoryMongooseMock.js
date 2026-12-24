/**
 * Minimal in-memory Mongoose model stub for testing production controllers,
 * middleware, simulator, and WebSocket hub in offline / no-mongod environments.
 * Supports unique-index checks (code 11000), $gt/$lt/$or/$set/$setOnInsert,
 * lean(), sort(), limit(), select(), markModified(), save(), toObject(), toSafeJSON().
 */
const mongoose = require('mongoose');

function getPath(obj, path) {
  return path.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
}

function setPath(obj, path, val) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const p = parts[i];
    if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {};
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = val;
}

function matchesVal(actual, cond) {
  if (cond && typeof cond === 'object' && !(cond instanceof Date) && !(cond instanceof mongoose.Types.ObjectId)) {
    if ('$gt' in cond && !(actual > cond.$gt)) return false;
    if ('$gte' in cond && !(actual >= cond.$gte)) return false;
    if ('$lt' in cond && !(actual < cond.$lt)) return false;
    if ('$lte' in cond && !(actual <= cond.$lte)) return false;
    if ('$ne' in cond && actual === cond.$ne) return false;
    if ('$in' in cond && !cond.$in.includes(actual)) return false;
    return true;
  }
  if (actual instanceof mongoose.Types.ObjectId || cond instanceof mongoose.Types.ObjectId) {
    return String(actual) === String(cond);
  }
  if (cond === null) return actual == null;
  return actual === cond;
}

function matchesQuery(doc, query = {}) {
  for (const [key, cond] of Object.entries(query)) {
    if (key === '$or') {
      if (!cond.some((sub) => matchesQuery(doc, sub))) return false;
      continue;
    }
    if (key === '$and') {
      if (!cond.every((sub) => matchesQuery(doc, sub))) return false;
      continue;
    }
    const actual = getPath(doc, key);
    if (!matchesVal(actual, cond)) return false;
  }
  return true;
}

function deepClone(val) {
  if (val === null || typeof val !== 'object') return val;
  if (val instanceof Date) return new Date(val.getTime());
  if (val instanceof mongoose.Types.ObjectId) return new mongoose.Types.ObjectId(val.toString());
  if (Array.isArray(val)) return val.map(deepClone);
  const out = {};
  for (const [k, v] of Object.entries(val)) out[k] = deepClone(v);
  return out;
}

function attachInMemoryStore(Model, { uniqueKeys = [], defaultsFn = () => ({}), extraMethods = {}, hooks = {} } = {}) {
  const docs = [];

  function checkUnique(candidate, excludeId = null) {
    for (const fields of uniqueKeys) {
      const conflict = docs.find((d) => {
        if (excludeId && String(d._id) === String(excludeId)) return false;
        return fields.every((f) => String(getPath(d, f)) === String(getPath(candidate, f)));
      });
      if (conflict) {
        const err = new Error(`E11000 duplicate key error on [${fields.join(', ')}]`);
        err.code = 11000;
        throw err;
      }
    }
  }

  function wrapDoc(raw) {
    if (!raw) return null;
    const obj = deepClone(raw);

    // Give arrays a Mongoose-style .set() helper (used by Match.innings.set)
    for (const v of Object.values(obj)) {
      if (Array.isArray(v) && !v.set) {
        Object.defineProperty(v, 'set', {
          value(idx, item) {
            this[idx] = item;
          },
          enumerable: false,
        });
      }
    }

    const doc = Object.assign(obj, {
      ...extraMethods,
      markModified() {},
      toObject() {
        const plain = {};
        for (const [k, v] of Object.entries(this)) {
          if (typeof v !== 'function') plain[k] = deepClone(v);
        }
        return plain;
      },
      async save() {
        const plain = this.toObject();
        plain.updatedAt = new Date();
        checkUnique(plain, plain._id);
        const idx = docs.findIndex((d) => String(d._id) === String(plain._id));
        if (idx >= 0) docs[idx] = plain;
        else docs.push(plain);
        return wrapDoc(plain);
      },
    });
    return doc;
  }

  function makeQuery(runner) {
    let sortSpec = null;
    let limitCount = null;
    let selectSpec = null;
    let isLean = false;

    const queryObj = {
      sort(s) {
        sortSpec = s;
        return this;
      },
      limit(n) {
        limitCount = n;
        return this;
      },
      select(s) {
        selectSpec = s;
        return this;
      },
      lean() {
        isLean = true;
        return this;
      },
      then(resolve, reject) {
        Promise.resolve()
          .then(() => runner({ sortSpec, limitCount, selectSpec, isLean }))
          .then(resolve, reject);
      },
    };
    return queryObj;
  }

  function applySelect(raw, selectSpec) {
    if (!selectSpec || !raw) return raw;
    const copy = deepClone(raw);
    if (typeof selectSpec === 'string' && !selectSpec.startsWith('+')) {
      const fields = selectSpec.split(/\s+/).filter(Boolean);
      const out = { _id: copy._id };
      for (const f of fields) out[f] = copy[f];
      return out;
    }
    return copy;
  }

  function applySort(list, sortSpec) {
    if (!sortSpec) return list;
    const entries = Object.entries(sortSpec);
    return [...list].sort((a, b) => {
      for (const [field, dir] of entries) {
        const av = getPath(a, field);
        const bv = getPath(b, field);
        if (av === bv) continue;
        if (av == null) return dir;
        if (bv == null) return -dir;
        if (av < bv) return -dir;
        if (av > bv) return dir;
      }
      return 0;
    });
  }

  Model._store = docs;

  Model.find = (filter = {}) =>
    makeQuery(async ({ sortSpec, limitCount, selectSpec, isLean }) => {
      if (hooks.beforeFind) await hooks.beforeFind(filter);
      let res = docs.filter((d) => matchesQuery(d, filter));
      res = applySort(res, sortSpec);
      if (limitCount != null) res = res.slice(0, limitCount);
      return res.map((r) => {
        const selected = applySelect(r, selectSpec);
        return isLean ? deepClone(selected) : wrapDoc(selected);
      });
    });

  Model.findOne = (filter = {}) =>
    makeQuery(async ({ sortSpec, selectSpec, isLean }) => {
      let res = docs.filter((d) => matchesQuery(d, filter));
      res = applySort(res, sortSpec);
      if (res.length === 0) return null;
      const selected = applySelect(res[0], selectSpec);
      return isLean ? deepClone(selected) : wrapDoc(selected);
    });

  Model.findById = (id) => Model.findOne({ _id: id });

  Model.create = async (payload) => {
    const now = new Date();
    const doc = {
      _id: new mongoose.Types.ObjectId(),
      createdAt: now,
      updatedAt: now,
      ...defaultsFn(),
      ...deepClone(payload),
    };
    checkUnique(doc);
    docs.push(doc);
    return wrapDoc(doc);
  };

  Model.countDocuments = async (filter = {}) =>
    docs.filter((d) => matchesQuery(d, filter)).length;

  Model.exists = async (filter = {}) => {
    const found = docs.find((d) => matchesQuery(d, filter));
    return found ? { _id: found._id } : null;
  };

  Model.updateOne = async (filter, update) => {
    const idx = docs.findIndex((d) => matchesQuery(d, filter));
    if (idx < 0) return { modifiedCount: 0 };
    const next = deepClone(docs[idx]);
    if (update.$set) {
      for (const [k, v] of Object.entries(update.$set)) setPath(next, k, deepClone(v));
    }
    next.updatedAt = new Date();
    checkUnique(next, next._id);
    docs[idx] = next;
    return { modifiedCount: 1 };
  };

  Model.findOneAndUpdate = (filter, update, options = {}) =>
    makeQuery(async ({ isLean }) => {
      let idx = docs.findIndex((d) => matchesQuery(d, filter));
      if (idx < 0) {
        if (!options.upsert) return null;
        const created = {
          _id: new mongoose.Types.ObjectId(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...defaultsFn(),
          ...(update.$setOnInsert ? deepClone(update.$setOnInsert) : {}),
          ...(update.$set ? deepClone(update.$set) : {}),
        };
        checkUnique(created);
        docs.push(created);
        return isLean ? deepClone(created) : wrapDoc(created);
      }
      const next = deepClone(docs[idx]);
      if (update.$set) {
        for (const [k, v] of Object.entries(update.$set)) setPath(next, k, deepClone(v));
      }
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          setPath(next, k, (getPath(next, k) || 0) + v);
        }
      }
      next.updatedAt = new Date();
      checkUnique(next, next._id);
      docs[idx] = next;
      return isLean ? deepClone(next) : wrapDoc(next);
    });

  Model.aggregate = async (pipeline) => {
    // Handles leaderboard aggregation pipeline directly on stored predictions
    const matchStage = pipeline.find((s) => s.$match)?.$match || {};
    const filtered = docs.filter((d) => matchesQuery(d, matchStage));
    const map = new Map();
    for (const p of filtered) {
      const key = String(p.userId);
      if (!map.has(key)) {
        map.set(key, {
          _id: p.userId,
          username: p.userName,
          totalPoints: 0,
          totalPredictions: 0,
          scoredPredictions: 0,
          correctPredictions: 0,
          adjacentPredictions: 0,
        });
      }
      const row = map.get(key);
      row.totalPredictions += 1;
      if (p.scored) {
        row.scoredPredictions += 1;
        row.totalPoints += p.points || 0;
        if (p.points === 10) row.correctPredictions += 1;
        if (p.points === 3) row.adjacentPredictions += 1;
      }
    }
    const rows = Array.from(map.values()).sort(
      (a, b) =>
        b.totalPoints - a.totalPoints ||
        b.correctPredictions - a.correctPredictions ||
        a.totalPredictions - b.totalPredictions ||
        a.username.localeCompare(b.username)
    );
    const limitVal = pipeline.find((s) => s.$limit)?.$limit;
    return limitVal ? rows.slice(0, limitVal) : rows;
  };

  return docs;
}

module.exports = { attachInMemoryStore };
