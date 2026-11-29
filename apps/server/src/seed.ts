import type Database from 'better-sqlite3';
import {
  DEFAULT_INDORE_RATE_CARD,
  type Farmer,
  type Settings,
} from '@parchi/core';

export const DEFAULT_SETTINGS: Settings = {
  firmNameHi: 'श्री गणेश आढ़त (sample)',
  firmNameEn: 'Sri Ganesh Aadhat (sample)',
  proprietor: 'रामेश्वर पाटीदार (sample)',
  mandiNameHi: 'कृषि उपज मंडी, इंदौर',
  mandiNameEn: 'Krishi Upaj Mandi, Indore',
  licenceNo: 'MP-IND-0421 (sample)',
  uiLang: 'hi',
  slipSize: 'a5',
  upiCapPaise: 10_000_000, // ₹1,00,000
  dailyUpiCapPaise: 20_000_000, // ₹2,00,000
  speechLang: 'hi-IN',
  confirmStep: 'risky',
  profile: 'demo',
  upiSplit: 'greedy',
};

export const SEED_FARMERS: Array<Omit<Farmer, 'createdAt'>> = [
  { id: 'f_01_ramlal_dep', nameHi: 'रामलाल पाटीदार', nameEn: 'Ramlal Patidar', aliases: ['ramlal'], village: 'Depalpur', phone: '9826011001', upiVpa: 'ramlal.patidar@upi' },
  { id: 'f_02_ramlal_san', nameHi: 'रामलाल वर्मा', nameEn: 'Ramlal Verma', aliases: ['ramlal'], village: 'Sanwer', phone: '9826011002', upiVpa: 'ramlal.verma@upi' },
  { id: 'f_03_kailash_mhow', nameHi: 'कैलाश माली', nameEn: 'Kailash Mali', aliases: ['kailash'], village: 'Mhow', phone: '9826011003', upiVpa: 'kailash@upi' },
  { id: 'f_04_mohan_hatod', nameHi: 'मोहन चौधरी', nameEn: 'Mohan Choudhary', aliases: ['mohan'], village: 'Hatod', phone: '9826011004', upiVpa: 'mohan@upi' },
  { id: 'f_05_suresh_gautam', nameHi: 'सुरेश यादव', nameEn: 'Suresh Yadav', aliases: ['suresh'], village: 'Gautampura', phone: '9826011005', upiVpa: 'suresh.yadav@upi' },
  { id: 'f_06_mahesh_betma', nameHi: 'महेश जाट', nameEn: 'Mahesh Jat', aliases: ['mahesh'], village: 'Betma', phone: '9826011006', upiVpa: 'mahesh@upi' },
  { id: 'f_07_ramesh_kampel', nameHi: 'रमेश धाकड़', nameEn: 'Ramesh Dhakad', aliases: ['ramesh'], village: 'Kampel', phone: '9826011007', upiVpa: 'ramesh@upi' },
  { id: 'f_08_dinesh_dep', nameHi: 'दिनेश पटेल', nameEn: 'Dinesh Patel', aliases: ['dinesh'], village: 'Depalpur', phone: '9826011008', upiVpa: 'dinesh@upi' },
  { id: 'f_09_gopal_san', nameHi: 'गोपाल शर्मा', nameEn: 'Gopal Sharma', aliases: ['gopal'], village: 'Sanwer', phone: '9826011009', upiVpa: 'gopal@upi' },
  { id: 'f_10_shankar_mhow', nameHi: 'शंकर ठाकुर', nameEn: 'Shankar Thakur', aliases: ['shankar'], village: 'Mhow', phone: '9826011010', upiVpa: 'shankar@upi' },
  { id: 'f_11_babulal_hatod', nameHi: 'बाबूलाल प्रजापत', nameEn: 'Babulal Prajapat', aliases: ['babulal'], village: 'Hatod', phone: '', upiVpa: '' },
  { id: 'f_12_lakhan_gautam', nameHi: 'लखन सोलंकी', nameEn: 'Lakhan Solanki', aliases: ['lakhan'], village: 'Gautampura', phone: '', upiVpa: '' },
  { id: 'f_13_kamal_betma', nameHi: 'कमल मालवीय', nameEn: 'Kamal Malviya', aliases: ['kamal'], village: 'Betma', phone: '', upiVpa: '' },
  { id: 'f_14_jagdish_kampel', nameHi: 'जगदीश नागर', nameEn: 'Jagdish Nagar', aliases: ['jagdish'], village: 'Kampel', phone: '', upiVpa: '' },
  { id: 'f_15_bhagwan_dep', nameHi: 'भगवान सिंह', nameEn: 'Bhagwan Singh', aliases: ['bhagwan'], village: 'Depalpur', phone: '', upiVpa: '' },
  { id: 'f_16_premlal_san', nameHi: 'प्रेमलाल राठौर', nameEn: 'Premlal Rathore', aliases: ['premlal'], village: 'Sanwer', phone: '', upiVpa: '' },
  { id: 'f_17_omprakash_mhow', nameHi: 'ओमप्रकाश जोशी', nameEn: 'Omprakash Joshi', aliases: ['omprakash'], village: 'Mhow', phone: '', upiVpa: '' },
  { id: 'f_18_hariram_hatod', nameHi: 'हरिराम कुमावत', nameEn: 'Hariram Kumawat', aliases: ['hariram'], village: 'Hatod', phone: '', upiVpa: '' },
  { id: 'f_19_narayan_betma', nameHi: 'नारायण मंडलोई', nameEn: 'Narayan Mandloi', aliases: ['narayan'], village: 'Betma', phone: '', upiVpa: '' },
  { id: 'f_20_satish_kampel', nameHi: 'सतीश चौहान', nameEn: 'Satish Chouhan', aliases: ['satish'], village: 'Kampel', phone: '', upiVpa: '' },
];

export function seedDatabaseIfEmpty(db: Database.Database): void {
  const now = new Date().toISOString();

  const existingSettings = db
    .prepare("SELECT value FROM settings WHERE key = 'app'")
    .get() as { value: string } | undefined;

  if (!existingSettings) {
    db.prepare("INSERT INTO settings (key, value) VALUES ('app', ?)").run(
      JSON.stringify(DEFAULT_SETTINGS),
    );
  }

  const cardCount = (db.prepare('SELECT COUNT(*) as c FROM rate_cards').get() as { c: number }).c;
  if (cardCount === 0) {
    db.prepare(
      'INSERT INTO rate_cards (id, effective_from, json, created_at) VALUES (?, ?, ?, ?)',
    ).run(
      DEFAULT_INDORE_RATE_CARD.id,
      DEFAULT_INDORE_RATE_CARD.effectiveFrom,
      JSON.stringify(DEFAULT_INDORE_RATE_CARD),
      now,
    );
  }

  const farmerCount = (db.prepare('SELECT COUNT(*) as c FROM farmers').get() as { c: number }).c;
  if (farmerCount === 0) {
    const insertFarmer = db.prepare(
      'INSERT INTO farmers (id, name_hi, name_en, aliases, village, phone, upi_vpa, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    const tx = db.transaction(() => {
      for (const f of SEED_FARMERS) {
        insertFarmer.run(
          f.id,
          f.nameHi,
          f.nameEn,
          JSON.stringify(f.aliases),
          f.village,
          f.phone,
          f.upiVpa,
          now,
        );
      }
    });
    tx();
  }
}
