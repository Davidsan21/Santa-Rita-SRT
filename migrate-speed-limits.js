const { neon } = require('@neondatabase/serverless');

const dbUrl =
  process.env.DATABASE_URL ||
  'postgresql://neondb_owner:npg_GkmxUb3EDR0O@ep-lively-thunder-b6w3ew0m-pooler.c-2.sa-east-1.aws.neon.tech/neondb?sslmode=require';

const sql = neon(dbUrl);

async function runMigration() {
  console.log('Iniciando migração no Neon PostgreSQL...');

  await sql`
    CREATE TABLE IF NOT EXISTS vehicle_speed_limits (
      carro VARCHAR(50) PRIMARY KEY,
      imei VARCHAR(50) NOT NULL,
      capacidade INT DEFAULT 0,
      max_speed INT DEFAULT 90,
      rain_max_speed INT DEFAULT 250,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS dispatched_messages (
      id SERIAL PRIMARY KEY,
      carro VARCHAR(50) NOT NULL,
      imei VARCHAR(50) NOT NULL,
      msg TEXT NOT NULL,
      alarme INT DEFAULT 1,
      speed INT DEFAULT 0,
      max_speed INT DEFAULT 90,
      trigger_type VARCHAR(50) DEFAULT 'MANUAL',
      status VARCHAR(20) DEFAULT 'ENVIADA',
      sent_by VARCHAR(100) DEFAULT 'David.santos',
      sent_at TIMESTAMPTZ DEFAULT NOW(),
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `;

  await sql`ALTER TABLE dispatched_messages ADD COLUMN IF NOT EXISTS speed INT DEFAULT 0;`;
  await sql`ALTER TABLE dispatched_messages ADD COLUMN IF NOT EXISTS max_speed INT DEFAULT 90;`;
  await sql`ALTER TABLE dispatched_messages ADD COLUMN IF NOT EXISTS trigger_type VARCHAR(50) DEFAULT 'MANUAL';`;
  await sql`ALTER TABLE dispatched_messages ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'ENVIADA';`;
  await sql`ALTER TABLE dispatched_messages ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ DEFAULT NOW();`;
  await sql`ALTER TABLE dispatched_messages ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;`;

  // 26 Veículos Oficiais extraídos do PDF da Cittati / Auttran (23/11/2026)
  const vehicles = [
    { idveic: 49, carro: '201', imei: '868183032372901', max: 90, rain: 120, cap: 31 },
    { idveic: 40, carro: '203', imei: '866039048186390', max: 90, rain: 250, cap: 31 },
    { idveic: 54, carro: '205', imei: '866039043642413', max: 60, rain: 250, cap: 0 },
    { idveic: 57, carro: '207', imei: '864866055635915', max: 90, rain: 250, cap: 0 },
    { idveic: 42, carro: '211', imei: '867857034094487', max: 90, rain: 250, cap: 31 },
    { idveic: 46, carro: '213', imei: '866039048123088', max: 90, rain: 250, cap: 31 },
    { idveic: 48, carro: '551', imei: '867857034080460', max: 90, rain: 250, cap: 48 },
    { idveic: 53, carro: '555', imei: '867857034061775', max: 90, rain: 250, cap: 48 },
    { idveic: 37, carro: '571', imei: '866039049757728', max: 90, rain: 250, cap: 48 },
    { idveic: 47, carro: '573', imei: '866039047992269', max: 90, rain: 250, cap: 46 },
    { idveic: 45, carro: '705', imei: '866039043601963', max: 90, rain: 250, cap: 46 },
    { idveic: 41, carro: '707', imei: '866039048120720', max: 90, rain: 250, cap: 46 },
    { idveic: 61, carro: '771', imei: '868183032205960', max: 90, rain: 250, cap: 0 },
    { idveic: 52, carro: '773', imei: '866039048122031', max: 90, rain: 250, cap: 46 },
    { idveic: 36, carro: '775', imei: '864866055593783', max: 90, rain: 250, cap: 46 },
    { idveic: 43, carro: '777', imei: '866039049760276', max: 90, rain: 250, cap: 46 },
    { idveic: 59, carro: '779', imei: '867857034081872', max: 90, rain: 250, cap: 0 },
    { idveic: 60, carro: '8670', imei: '868298063658356', max: 90, rain: 250, cap: 0 },
    { idveic: 56, carro: '905', imei: '866039048102900', max: 90, rain: 250, cap: 0 },
    { idveic: 55, carro: '907', imei: '866039049762595', max: 90, rain: 250, cap: 0 },
    { idveic: 44, carro: '909', imei: '866039043643064', max: 90, rain: 250, cap: 31 },
    { idveic: 62, carro: '9170', imei: '867857034876875', max: 90, rain: 250, cap: 0 },
    { idveic: 38, carro: '961', imei: '866039043645622', max: 90, rain: 250, cap: 17 },
    { idveic: 50, carro: '963', imei: '868298063656798', max: 90, rain: 250, cap: 17 },
    { idveic: 39, carro: '965', imei: '866039049762363', max: 90, rain: 250, cap: 17 },
    { idveic: 58, carro: '967', imei: '866039049761084', max: 90, rain: 250, cap: 0 }
  ];

  for (const v of vehicles) {
    await sql`
      INSERT INTO vehicle_speed_limits (carro, imei, capacidade, max_speed, rain_max_speed, updated_at)
      VALUES (${v.carro}, ${v.imei}, ${v.cap}, ${v.max}, ${v.rain}, NOW())
      ON CONFLICT (carro)
      DO UPDATE SET
        imei = EXCLUDED.imei,
        capacidade = EXCLUDED.capacidade,
        rain_max_speed = EXCLUDED.rain_max_speed;
    `;
  }

  const rows = await sql`SELECT carro, imei, max_speed, rain_max_speed FROM vehicle_speed_limits ORDER BY carro`;
  console.log(`Sucesso! ${rows.length} veículos gravados no Neon PostgreSQL.`);
  console.log('Amostra:', rows.slice(0, 4));
}

runMigration().catch((err) => {
  console.error('Erro na migração:', err);
  process.exit(1);
});
