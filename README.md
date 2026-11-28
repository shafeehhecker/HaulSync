# 🚛 HaulSync — Open Source Logistics Operating System

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Docker](https://img.shields.io/badge/Docker-ready-blue.svg)](https://www.docker.com/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Node.js](https://img.shields.io/badge/Node.js-20+-green.svg)](https://nodejs.org/)

> **A self-hostable, full-stack freight and logistics management platform — built for enterprises, transport companies, and consignors.**

HaulSync digitizes your entire logistics workflow: RFQ-based indenting, real-time shipment tracking, fleet management, POD collection, invoice reconciliation, and analytics — all in one open-source platform you fully control.

---
<img width="1278" height="697" alt="image" src="https://github.com/user-attachments/assets/4879e911-e5be-46bc-be81-9c57bed095b1" />


## ✨ Features

| Module | Description |
|--------|-------------|
| 📋 **RFQ Indenting** | Post truck requirements, receive transporter quotes, auto-select via rules |
| 🚚 **Shipment Tracking** | Real-time trip tracking with halt/delay detection |
| 🚛 **Fleet Management** | Vehicle master, maintenance records, availability calendar |
| 👤 **Driver Management** | Driver profiles, license tracking, performance scoring |
| 🏢 **Company/Broker Masters** | Full directory of transporters, brokers, and consignees |
| 📄 **POD Management** | Digital proof of delivery with image upload |
| 💰 **Invoice Reconciliation** | Match freight invoices against trips automatically |
| 📊 **Analytics Dashboard** | Transporter performance, route analysis, cost trends |
| 📑 **Auto MIS Reports** | Scheduled PDF/Excel report generation |
| 👥 **Multi-Level Users** | Unlimited users with role-based access control |
| 🛣️ **Route Management** | Define, optimize, and analyze freight routes |
| 🔌 **Integrations** *(1.4)* | Signed webhooks (JSON, Slack, Teams), scoped API keys, versioned `/api/v1`, OpenAPI spec |
| 🛰️ **GPS / Telematics** *(1.4)* | Ingest GPS pings, last-known position, auto-departure and geofence arrival |
| 🔔 **Notifications** *(1.4)* | Live in-app alerts + optional email for delays, awards, PODs and compliance |
| 🛡️ **Compliance** *(1.4)* | Insurance, PUC, fitness, permit, licence and e-way bill expiry alerts |
| 🔗 **Public Tracking Links** *(1.4)* | Revocable read-only tracking page for consignees |
| 📜 **Audit Log** *(1.4)* | Who did what, when and from where, including API-key actions |
| 📥 **CSV Import/Export** *(1.4)* | Bulk-load vehicles and drivers with validation; export full datasets |

---

## 📸 Screenshots (v1.4)

| Dashboard | Live shipment tracking |
|---|---|
| ![Dashboard](docs/screenshots/02-dashboard.png) | ![Shipment detail](docs/screenshots/05-shipment-detail.png) |
| **Integrations — webhooks** | **Compliance center** |
| ![Webhooks](docs/screenshots/13-integrations-webhooks.png) | ![Compliance](docs/screenshots/12-compliance.png) |
| **Public tracking page** | **Notifications** |
| ![Public tracking](docs/screenshots/07-public-tracking.png) | ![Notifications](docs/screenshots/03-notifications.png) |

More in [docs/screenshots](docs/screenshots): fleet, CSV import, API keys, webhook delivery log, audit log and more.

---

## 🏗️ Architecture

```
haulsync/
├── backend/          # Node.js + Express + Prisma API
├── frontend/         # React + Vite + Tailwind SPA
├── docs/             # Architecture & API documentation
├── docker-compose.yml
└── .env.example
```

**Tech Stack:**
- **Backend**: Node.js 20, Express.js, Prisma ORM, PostgreSQL 15, Socket.io
- **Frontend**: React 18, Vite, Tailwind CSS, React Router v6, Recharts
- **Auth**: JWT + bcrypt
- **Infra**: Docker, Docker Compose, Nginx (reverse proxy)

---

## 🚀 Quick Start (Docker — Recommended)

### Prerequisites
- Docker 24+
- Docker Compose v2+

### 1. Clone the repository
```bash
git clone https://github.com/shafeehhecker/haulsync.git
cd haulsync
```

### 2. Configure environment
```bash
cp .env.example .env
# Edit .env with your settings (DB password, JWT secret, etc.)
nano .env
```

### 3. Launch all services
```bash
docker compose up -d
```

### 4. Seed demo data
Migrations run automatically when the backend container starts.
```bash
docker compose exec backend node prisma/seed.js
```

> **Upgrading from 1.3?** Follow [docs/UPGRADING-1.4.md](docs/UPGRADING-1.4.md). It has a one-time migration baseline step.

### 5. Access the app
- **Frontend**: http://localhost:3000
- **Backend API**: http://localhost:5000
- **Default login**: `admin@haulsync.local` / `Admin@1234`

---

## 🛠️ Manual Setup (Development)

### Prerequisites
- Node.js 20+
- PostgreSQL 15+
- npm or yarn

### Backend

```bash
cd backend
cp .env.example .env
# Edit .env with your PostgreSQL credentials
npm install
npx prisma migrate deploy
node prisma/seed.js
npm run dev
npm test            # unit tests
```

### Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Frontend runs on `http://localhost:5173`, backend on `http://localhost:5000`.

---

## 📖 Documentation

- [Changelog](CHANGELOG.md) · [Upgrading to 1.4](docs/UPGRADING-1.4.md)
- [Integrations Guide](docs/INTEGRATIONS.md): webhooks, API keys, GPS/telematics
- [API Reference](docs/API.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Architecture Overview](docs/ARCHITECTURE.md)
- [Contributing Guide](CONTRIBUTING.md)

---

## 🔐 Default Roles

| Role | Permissions |
|------|-------------|
| `SUPER_ADMIN` | Full access to all modules |
| `ADMIN` | All operations except user management |
| `MANAGER` | Create/edit RFQs, shipments, view reports |
| `OPERATOR` | Create shipments, update tracking |
| `VIEWER` | Read-only access to assigned modules |
| `TRANSPORTER` | View & respond to RFQs assigned to them |

---

## 🤝 Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) first.

```bash
# Fork the repo, then:
git checkout -b feature/your-feature-name
git commit -m "feat: add your feature"
git push origin feature/your-feature-name
# Open a Pull Request
```
## Design System

This module uses **teal** (`#14B8A6`) as its accent color to distinguish it from:
- **HaulSync Core** — Amber / Yellow (`#F59E0B`)
- **HaulSync TMS** — Purple (`#8B5CF6`)
- **HaulSync WMS** — Blue (`#3B82F6`)
- **HaulSync In-Plant** — **Teal** (`#14B8A6`) ✅

All modules share the same dark base (`zinc-950`), Syne + DM Sans typography, and the ⚡ Zap lightning logo — just colored differently per module.
---

## 📜 License

MIT License — see [LICENSE](LICENSE) for details.

---

## 🙏 Acknowledgements
Part of the HaulSync open-source logistics ecosystem.
Built with ❤️ for the logistics community. Open-source forever.
