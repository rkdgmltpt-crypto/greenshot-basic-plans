#!/usr/bin/env node
/**
 * 도시·군기본계획 JSON 및 삽도 이미지 무결성 검증 스크립트 (외부 패키지 불필요)
 * 사용법: node validate.mjs
 */
import fs from "node:fs";
import path from "node:path";

const ALLOWED_SIDO = new Set([
  "서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종",
  "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주",
]);

const rootDir = process.cwd();
const plansDir = path.join(rootDir, "plans");

if (!fs.existsSync(plansDir)) {
  console.error("오류: plans/ 폴더가 없습니다.");
  process.exit(1);
}

let checked = 0;
let errors = 0;
let warnings = 0;

function err(file, msg) {
  console.error(`❌ [${file}] ${msg}`);
  errors += 1;
}

function warn(file, msg) {
  console.warn(`⚠️  [${file}] ${msg}`);
  warnings += 1;
}

for (const sidoEntry of fs.readdirSync(plansDir, { withFileTypes: true })) {
  const sidoName = sidoEntry.name.normalize("NFC");
  if (sidoName.startsWith("_") || sidoName.startsWith(".")) continue;
  if (!sidoEntry.isDirectory()) {
    warn(`plans/${sidoName}`, "시·도 약칭 폴더 안에 배치해 주세요.");
    continue;
  }
  if (!ALLOWED_SIDO.has(sidoName)) {
    err(`plans/${sidoName}`, `허용되지 않은 시·도 폴더명입니다. (허용: ${[...ALLOWED_SIDO].join(", ")})`);
    continue;
  }

  const sidoPath = path.join(plansDir, sidoEntry.name);
  for (const fileEntry of fs.readdirSync(sidoPath, { withFileTypes: true })) {
    const fileName = fileEntry.name.normalize("NFC");
    if (!fileEntry.isFile() || !fileName.endsWith(".json") || fileName.startsWith("_")) continue;
    const rel = `plans/${sidoName}/${fileName}`;
    const full = path.join(sidoPath, fileEntry.name);
    checked += 1;

    let data;
    try {
      data = JSON.parse(fs.readFileSync(full, "utf8"));
    } catch (e) {
      err(rel, `JSON 문법 오류: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }

    if (typeof data.planName !== "string" || !data.planName.trim()) {
      err(rel, "필수 항목 planName(계획 공식 명칭)이 비어 있습니다.");
    }
    if (typeof data.source !== "string" || !data.source.trim()) {
      err(rel, "필수 항목 source(공식 출처)가 비어 있습니다.");
    }
    if (data.targetYear != null && (typeof data.targetYear !== "number" || !Number.isFinite(data.targetYear))) {
      err(rel, "targetYear는 숫자여야 합니다.");
    }
    if (data.plannedPopulation != null && (typeof data.plannedPopulation !== "number" || data.plannedPopulation <= 0)) {
      err(rel, "plannedPopulation은 양수여야 합니다. 미확인 시 필드를 삭제하세요.");
    }

    if (Array.isArray(data.livingZones)) {
      data.livingZones.forEach((z, idx) => {
        if (!z || typeof z.name !== "string" || !z.name.trim() || typeof z.role !== "string" || !z.role.trim()) {
          err(rel, `livingZones[${idx}]에 name과 role이 모두 필요합니다.`);
        }
        if (z?.plannedPopulation != null && (typeof z.plannedPopulation !== "number" || z.plannedPopulation <= 0)) {
          err(rel, `livingZones[${idx}].plannedPopulation은 양수여야 합니다.`);
        }
      });
    }

    if (data.landUse && typeof data.landUse === "object") {
      for (const k of ["totalKm2", "urbanizedKm2", "plannedKm2", "conservationKm2"]) {
        const v = data.landUse[k];
        if (v != null && (typeof v !== "number" || v < 0)) {
          err(rel, `landUse.${k}는 0 이상 숫자여야 합니다.`);
        }
      }
    }

    if (Array.isArray(data.figs)) {
      data.figs.forEach((f, idx) => {
        if (!f || typeof f.file !== "string" || !f.file.trim() || typeof f.caption !== "string" || !f.caption.trim()) {
          err(rel, `figs[${idx}]에 file과 caption이 모두 필요합니다.`);
          return;
        }
        if (/^https?:/i.test(f.file)) return;
        const imgPath = path.join(rootDir, f.file);
        if (!fs.existsSync(imgPath)) {
          err(rel, `figs[${idx}] 이미지 파일을 찾을 수 없습니다: ${f.file}`);
          return;
        }
        const sizeMb = fs.statSync(imgPath).size / (1024 * 1024);
        if (sizeMb > 2.0) {
          warn(rel, `figs[${idx}] 이미지 용량이 큽니다(${sizeMb.toFixed(2)}MB). 1.5MB 이하 JPG/WebP 압축을 권장합니다.`);
        }
      });
    }
  }
}

console.log(`\n검증 완료: ${checked}개 시·군 파일 확인 / 오류 ${errors}건 / 경고 ${warnings}건`);
if (errors > 0) process.exit(1);
