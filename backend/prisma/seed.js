const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

const inDays = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000);

async function main() {
  console.log('🌱 Seeding HaulSync database...');

  // Create default admin user
  const hashedPassword = await bcrypt.hash('Admin@1234', 10);

  const adminCompany = await prisma.company.upsert({
    where: { id: 'seed-company-001' },
    update: {},
    create: {
      id: 'seed-company-001',
      name: 'HaulSync Demo Corp',
      type: 'SHIPPER',
      gstin: '29ABCDE1234F1Z5',
      city: 'Bangalore',
      state: 'Karnataka',
      phone: '9876543210',
      email: 'info@haulsyncdemo.com',
    },
  });

  const admin = await prisma.user.upsert({
    where: { email: 'admin@haulsync.local' },
    update: {},
    create: {
      name: 'Super Admin',
      email: 'admin@haulsync.local',
      password: hashedPassword,
      role: 'SUPER_ADMIN',
      companyId: adminCompany.id,
    },
  });

  // Seed transporter companies
  const transporter1 = await prisma.company.upsert({
    where: { id: 'seed-trans-001' },
    update: {},
    create: {
      id: 'seed-trans-001',
      name: 'FastMove Logistics',
      type: 'TRANSPORTER',
      city: 'Mumbai',
      state: 'Maharashtra',
      phone: '9111122222',
      email: 'ops@fastmove.in',
    },
  });

  const transporter2 = await prisma.company.upsert({
    where: { id: 'seed-trans-002' },
    update: {},
    create: {
      id: 'seed-trans-002',
      name: 'SafeCargo Express',
      type: 'TRANSPORTER',
      city: 'Delhi',
      state: 'Delhi',
      phone: '9222233333',
      email: 'info@safecargo.in',
    },
  });

  // Seed transporter users
  const tpHash = await bcrypt.hash('Trans@1234', 10);
  await prisma.user.upsert({
    where: { email: 'transporter@haulsync.local' },
    update: {},
    create: {
      name: 'Transport Manager',
      email: 'transporter@haulsync.local',
      password: tpHash,
      role: 'TRANSPORTER',
      companyId: transporter1.id,
    },
  });

  // Seed goods types
  const goods = ['General Cargo', 'FMCG', 'Pharmaceuticals', 'Electronics', 'Automobiles', 'Chemicals', 'Steel', 'Food & Beverages'];
  for (const g of goods) {
    await prisma.goodsType.upsert({
      where: { name: g },
      update: {},
      create: { name: g, isHazardous: g === 'Chemicals' },
    });
  }

  // Seed routes
  const routes = [
    { name: 'Bangalore → Mumbai', originCity: 'Bangalore', originState: 'Karnataka', destCity: 'Mumbai', destState: 'Maharashtra', distanceKm: 984, estimatedDays: 2, destLatitude: 19.076, destLongitude: 72.8777 },
    { name: 'Delhi → Kolkata', originCity: 'Delhi', originState: 'Delhi', destCity: 'Kolkata', destState: 'West Bengal', distanceKm: 1472, estimatedDays: 3, destLatitude: 22.5726, destLongitude: 88.3639 },
    { name: 'Mumbai → Chennai', originCity: 'Mumbai', originState: 'Maharashtra', destCity: 'Chennai', destState: 'Tamil Nadu', distanceKm: 1338, estimatedDays: 3, destLatitude: 13.0827, destLongitude: 80.2707 },
    { name: 'Hyderabad → Pune', originCity: 'Hyderabad', originState: 'Telangana', destCity: 'Pune', destState: 'Maharashtra', distanceKm: 560, estimatedDays: 1, destLatitude: 18.5204, destLongitude: 73.8567 },
  ];

  for (const r of routes) {
    await prisma.route.upsert({
      where: { id: `route-${r.originCity.toLowerCase()}-${r.destCity.toLowerCase()}` },
      update: { destLatitude: r.destLatitude, destLongitude: r.destLongitude },
      create: { id: `route-${r.originCity.toLowerCase()}-${r.destCity.toLowerCase()}`, ...r },
    });
  }

  // Seed vehicles
  const vehicles = [
    // Expiry dates are relative to today so the v1.4 compliance alerts have something to show.
    { registrationNo: 'KA01AB1234', type: 'TRUCK', capacity: 10, make: 'Tata', model: 'LPT 1613', companyId: transporter1.id, gpsDeviceId: 'GPS-DEMO-001', insuranceExpiry: inDays(180), pucExpiry: inDays(5), fitnessExpiry: inDays(300), permitExpiry: inDays(25) },
    { registrationNo: 'MH02CD5678', type: 'TRAILER', capacity: 25, make: 'Ashok Leyland', model: 'U-Truck 3118', companyId: transporter1.id, gpsDeviceId: 'GPS-DEMO-002', insuranceExpiry: inDays(-3), pucExpiry: inDays(90), fitnessExpiry: inDays(200), permitExpiry: inDays(365) },
    { registrationNo: 'DL03EF9012', type: 'CONTAINER', capacity: 20, make: 'Tata', model: 'Prima 4928', companyId: transporter2.id, insuranceExpiry: inDays(400), pucExpiry: inDays(120), fitnessExpiry: inDays(250), permitExpiry: inDays(180) },
  ];

  for (const v of vehicles) {
    await prisma.vehicle.upsert({
      where: { registrationNo: v.registrationNo },
      update: {},
      create: v,
    });
  }

  // Seed drivers
  const drivers = [
    { name: 'Ramesh Kumar', phone: '9500011111', licenseNo: 'KA0120210001234', companyId: transporter1.id },
    { name: 'Suresh Singh', phone: '9500022222', licenseNo: 'MH0220190005678', companyId: transporter1.id },
    { name: 'Mahesh Yadav', phone: '9500033333', licenseNo: 'DL0320220009012', companyId: transporter2.id },
  ];

  for (const d of drivers) {
    await prisma.driver.upsert({
      where: { phone: d.phone },
      update: {},
      create: { ...d, licenseExpiry: d.phone === '9500033333' ? inDays(12) : new Date('2028-01-01') },
    });
  }

  // Demo shipments (v1.4) — one in transit and running late, one delivered on time.
  const v1 = await prisma.vehicle.findUnique({ where: { registrationNo: 'KA01AB1234' } });
  const v3 = await prisma.vehicle.findUnique({ where: { registrationNo: 'DL03EF9012' } });
  const d1 = await prisma.driver.findUnique({ where: { phone: '9500011111' } });
  const d3 = await prisma.driver.findUnique({ where: { phone: '9500033333' } });
  const demoShipments = [
    {
      shipmentNumber: 'SHP-DEMO-0001', status: 'IN_TRANSIT', routeId: 'route-bangalore-mumbai',
      originCity: 'Bangalore', originState: 'Karnataka', destCity: 'Mumbai', destState: 'Maharashtra',
      vehicleId: v1.id, driverId: d1.id, weight: 8, freightAmount: 42000,
      loadingDate: inDays(-3), expectedDelivery: inDays(-1), lrNumber: 'LR-10021',
      events: [
        { eventType: 'DEPARTED', location: 'Peenya Industrial Area', city: 'Bangalore', state: 'Karnataka', recordedAt: inDays(-3) },
        { eventType: 'REACHED_CHECKPOINT', location: 'Hubli bypass', city: 'Hubli', state: 'Karnataka', recordedAt: inDays(-2) },
      ],
    },
    {
      shipmentNumber: 'SHP-DEMO-0002', status: 'DELIVERED', routeId: 'route-delhi-kolkata',
      originCity: 'Delhi', originState: 'Delhi', destCity: 'Kolkata', destState: 'West Bengal',
      vehicleId: v3.id, driverId: d3.id, weight: 18, freightAmount: 88000,
      loadingDate: inDays(-8), expectedDelivery: inDays(-4), actualDelivery: inDays(-5), lrNumber: 'LR-10022',
      events: [
        { eventType: 'DEPARTED', location: 'Okhla Phase II', city: 'Delhi', state: 'Delhi', recordedAt: inDays(-8) },
        { eventType: 'DELIVERED', location: 'Howrah warehouse', city: 'Kolkata', state: 'West Bengal', recordedAt: inDays(-5) },
      ],
    },
  ];
  for (const { events, ...s } of demoShipments) {
    const existing = await prisma.shipment.findUnique({ where: { shipmentNumber: s.shipmentNumber } });
    if (existing) continue;
    await prisma.shipment.create({
      data: {
        ...s, shipperCompanyId: adminCompany.id, createdById: admin.id,
        trackingEvents: { create: events },
      },
    });
  }

  console.log('✅ Seeding complete!');
  console.log('');
  console.log('🔑 Default credentials:');
  console.log('   Admin:       admin@haulsync.local       / Admin@1234');
  console.log('   Transporter: transporter@haulsync.local / Trans@1234');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
