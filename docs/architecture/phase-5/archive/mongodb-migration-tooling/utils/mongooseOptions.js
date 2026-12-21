import mongoose from 'mongoose';

function toIdString(value) {
  if (value instanceof mongoose.Types.ObjectId) {
    return value.toString();
  }
  if (value !== null && typeof value === 'object' && value._id) {
    return String(value._id);
  }
  return value;
}

/**
 * Normalizes Mongoose documents into plain API JSON objects:
 * - converts `_id` -> `id` (string)
 * - converts any ObjectId values (single or array) in `idFields` to strings
 * - removes `_id` and `__v`
 */
export function createSchemaOptions(idFields = []) {
  function serialize(_doc, ret) {
    ret.id = String(ret._id);
    delete ret._id;
    delete ret.__v;

    for (const field of idFields) {
      if (ret[field] == null) continue;
      ret[field] = Array.isArray(ret[field])
        ? ret[field].map(toIdString)
        : toIdString(ret[field]);
    }
    return ret;
  }

  return {
    timestamps: true,
    toJSON: { virtuals: true, transform: serialize },
    toObject: { virtuals: true, transform: serialize },
  };
}
