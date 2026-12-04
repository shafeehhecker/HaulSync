const path = require('path');

// Single source of truth for the uploads directory. In 1.3 the writer used a
// cwd-relative path while the reader resolved a different absolute path, so POD
// files could not be served. Override with UPLOAD_DIR in production.
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads'));

module.exports = { UPLOAD_DIR };
