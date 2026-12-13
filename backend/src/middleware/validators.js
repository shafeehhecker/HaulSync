const { body, param, query, validationResult } = require("express-validator");

// Helper: run validation and return 422 on failure
// Entity IDs: UUIDs for user-created rows, but seed data uses readable slugs
// (e.g. "seed-trans-001"), which isUUID() wrongly rejected in 1.3.
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const optionalId = (field) =>
  body(field).optional({ values: "falsy" }).matches(ID_RE).withMessage(`Invalid ${field}`);

const SHIPMENT_STATUSES = [
  "PENDING", "ASSIGNED", "IN_TRANSIT", "REACHED_DESTINATION",
  "DELIVERED", "POD_UPLOADED", "COMPLETED", "CANCELLED",
];

const TRACKING_EVENT_TYPES = [
  "CREATED", "PICKED_UP", "IN_TRANSIT", "DEPARTED", "ARRIVED", "REACHED_DESTINATION",
  "REACHED_CHECKPOINT", "DELIVERED", "DELAYED", "EXCEPTION", "HALTED", "RESUMED", "GPS_PING",
];

const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res
      .status(422)
      .json({ message: "Validation failed", errors: errors.array() });
  }
  next();
};

// ── Auth ──────────────────────────────────────────────────────────────────────
const loginRules = [
  body("email")
    .isEmail()
    .normalizeEmail()
    .withMessage("Valid email is required"),
  body("password").isLength({ min: 1 }).withMessage("Password is required"),
];

const changePasswordRules = [
  body("currentPassword")
    .notEmpty()
    .withMessage("Current password is required"),
  body("newPassword")
    .isLength({ min: 8 })
    .withMessage("New password must be at least 8 characters")
    .matches(/[A-Z]/)
    .withMessage("Must contain at least one uppercase letter")
    .matches(/[0-9]/)
    .withMessage("Must contain at least one number"),
];

// ── Users ─────────────────────────────────────────────────────────────────────
const createUserRules = [
  body("name")
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage("Name must be 2–100 characters"),
  body("email")
    .isEmail()
    .normalizeEmail()
    .withMessage("Valid email is required"),
  body("role")
    .isIn([
      "SUPER_ADMIN",
      "ADMIN",
      "MANAGER",
      "OPERATOR",
      "TRANSPORTER",
      "VIEWER",
    ])
    .withMessage("Invalid role"),
  body("password")
    .optional()
    .isLength({ min: 8 })
    .withMessage("Password must be at least 8 characters"),
];

const updateUserRules = [
  param("id").isUUID().withMessage("Invalid user ID"),
  body("name").optional().trim().isLength({ min: 2, max: 100 }),
  body("role")
    .optional()
    .isIn([
      "SUPER_ADMIN",
      "ADMIN",
      "MANAGER",
      "OPERATOR",
      "TRANSPORTER",
      "VIEWER",
    ])
    .withMessage("Invalid role"),
  body("isActive").optional().isBoolean(),
];

// ── Companies ─────────────────────────────────────────────────────────────────
const createCompanyRules = [
  body("name")
    .trim()
    .isLength({ min: 2, max: 200 })
    .withMessage("Company name is required"),
  body("type")
    .isIn(["SHIPPER", "TRANSPORTER", "BROKER", "CONSIGNEE", "BOTH"])
    .withMessage("Invalid company type"),
  body("email").optional().isEmail().normalizeEmail(),
  body("phone").optional().trim().isLength({ max: 20 }),
];

// ── Shipments ─────────────────────────────────────────────────────────────────
const createShipmentRules = [
  optionalId("shipperCompanyId"),
  optionalId("vehicleId"),
  optionalId("driverId"),
  optionalId("routeId"),
  optionalId("goodsTypeId"),
  body("originCity").trim().notEmpty().isLength({ max: 100 }),
  body("destCity").trim().notEmpty().isLength({ max: 100 }),
  body("loadingDate").isISO8601().withMessage("Valid loading date is required"),
  body("expectedDelivery").optional({ values: "falsy" }).isISO8601(),
  body("ewayBillExpiry").optional({ values: "falsy" }).isISO8601(),
  body("freightAmount").optional({ values: "falsy" }).isFloat({ min: 0 }),
  body("externalRef").optional({ values: "falsy" }).isString().isLength({ max: 100 }),
  body("destLatitude").optional({ values: "falsy" }).isFloat({ min: -90, max: 90 }),
  body("destLongitude").optional({ values: "falsy" }).isFloat({ min: -180, max: 180 }),
];

const updateShipmentRules = [
  param("id").isUUID().withMessage("Invalid shipment ID"),
  body("status").optional().isIn(SHIPMENT_STATUSES).withMessage("Invalid status"),
  optionalId("vehicleId"),
  optionalId("driverId"),
  body("expectedDelivery").optional({ values: "falsy" }).isISO8601(),
  body("ewayBillExpiry").optional({ values: "falsy" }).isISO8601(),
  body("freightAmount").optional({ values: "falsy" }).isFloat({ min: 0 }),
];

const trackingEventRules = [
  param("id").isUUID().withMessage("Invalid shipment ID"),
  body("eventType").isIn(TRACKING_EVENT_TYPES).withMessage("Invalid event type"),
  body("recordedAt").optional().isISO8601(),
  body("location").optional().trim(), // optional in validator since backend defaults it
  body("latitude").optional().isFloat({ min: -90, max: 90 }),
  body("longitude").optional().isFloat({ min: -180, max: 180 }),
];

// ── RFQ ───────────────────────────────────────────────────────────────────────
const createRFQRules = [
  body("title")
    .trim()
    .isLength({ min: 3, max: 200 })
    .withMessage("Title is required (3–200 chars)"),
  body("shipperCompanyId").notEmpty().matches(ID_RE).withMessage("Valid shipper company is required"),
  body("originCity").trim().notEmpty().withMessage("Origin city is required"),
  body("destCity")
    .trim()
    .notEmpty()
    .withMessage("Destination city is required"),
  body("originState").trim().notEmpty().withMessage("Origin state is required"),
  body("destState")
    .trim()
    .notEmpty()
    .withMessage("Destination state is required"),
  body("vehicleType").notEmpty().withMessage("Vehicle type is required"),
  body("loadingDate").notEmpty().withMessage("Loading date is required"),
  body("quantity").optional().isInt({ min: 1 }),
  body("weight").optional().isFloat({ min: 0 }),
  body("basePrice").optional().isFloat({ min: 0 }),
];

const submitQuoteRules = [
  param("id").isUUID().withMessage("Invalid RFQ ID"),
  body("amount")
    .isFloat({ min: 0.01 })
    .withMessage("Amount must be a positive number"),
  body("validUntil").optional().isISO8601(),
];

// ── Fleet / Drivers ───────────────────────────────────────────────────────────
const createVehicleRules = [
  body("registrationNo")
    .trim()
    .notEmpty()
    .isLength({ max: 20 })
    .withMessage("Registration number is required"),
  body("type").trim().notEmpty(),
  optionalId("companyId"),
  body("capacity").optional({ values: "falsy" }).isFloat({ min: 0 }),
  body("insuranceExpiry").optional({ values: "falsy" }).isISO8601(),
  body("pucExpiry").optional({ values: "falsy" }).isISO8601(),
  body("fitnessExpiry").optional({ values: "falsy" }).isISO8601(),
  body("permitExpiry").optional({ values: "falsy" }).isISO8601(),
];

const createDriverRules = [
  body("name")
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage("Name is required"),
  body("phone").trim().notEmpty().isLength({ max: 20 }),
  body("licenseNo").trim().notEmpty(),
  optionalId("companyId"),
  body("licenseExpiry").optional({ values: "falsy" }).isISO8601(),
];

// ── Invoices ──────────────────────────────────────────────────────────────────
const createInvoiceRules = [
  body("shipmentId").isUUID().withMessage("Invalid shipment ID"),
  body("companyId").matches(ID_RE).withMessage("Invalid company ID"),
  body("freightAmount")
    .isFloat({ min: 0 })
    .withMessage("Freight amount must be a non-negative number"),
  body("gstAmount").optional().isFloat({ min: 0 }),
  body("invoiceDate").isISO8601().withMessage("Valid invoice date is required"),
];

// ── Pagination ────────────────────────────────────────────────────────────────
const paginationRules = [
  query("page")
    .optional()
    .isInt({ min: 1 })
    .withMessage("Page must be a positive integer"),
  query("limit")
    .optional()
    .isInt({ min: 1, max: 200 })
    .withMessage("Limit must be between 1 and 200"),
];

module.exports = {
  validate,
  ID_RE,
  SHIPMENT_STATUSES,
  TRACKING_EVENT_TYPES,
  updateShipmentRules,
  loginRules,
  changePasswordRules,
  createUserRules,
  updateUserRules,
  createCompanyRules,
  createShipmentRules,
  trackingEventRules,
  createRFQRules,
  submitQuoteRules,
  createVehicleRules,
  createDriverRules,
  createInvoiceRules,
  paginationRules,
};
