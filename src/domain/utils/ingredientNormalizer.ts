/**
 * محرك تطبيع المواد الفعالة (Active Ingredient Normalizer)
 * يطابق قواعد التطبيع المطبّقة على syria_catalog.db و drug_interactions.db
 * لمعالجة الفواصل المتعددة، العيارات الملتصقة، والأملاح الصيدلانية في وقت التشغيل.
 */

const SALT_SUFFIXES: readonly string[] = [
  "DIHYDROCHLORIDE",
  "HYDROCHLORIDE",
  "HCL",
  "MONOSODIUM",
  "DISODIUM",
  "SODIUM",
  "POTASSIUM",
  "CALCIUM",
  "BESYLATE",
  "BESILATE",
  "MALEATE",
  "TARTRATE",
  "BITARTRATE",
  "SUCCINATE",
  "FUMARATE",
  "MESYLATE",
  "MESILATE",
  "TOSYLATE",
  "PHOSPHATE",
  "SULFATE",
  "SULPHATE",
  "ACETATE",
  "DIACETATE",
  "CITRATE",
  "GLUCONATE",
  "BROMIDE",
  "CHLORIDE",
  "NITRATE",
  "TRIHYDRATE",
  "DIHYDRATE",
  "MONOHYDRATE",
  "HEMIHYDRATE",
  "SESQUIHYDRATE",
  "PENTAHYDRATE",
  "ANHYDROUS",
  "DIPROPIONATE",
  "PROPIONATE",
  "VALERATE",
  "FUROATE",
  "ACETONIDE",
  "BUTYRATE",
  "ESTOLATE",
  "STEARATE",
  "PALMITATE",
  "TROMETHAMINE",
  "TROMETAMOL",
  "MEGLUMINE",
  "OXALATE",
  "BENZOATE",
  "AXETIL",
  "PROXETIL",
  "MEDOXOMIL",
  "CILEXETIL",
  "PIVOXIL",
  "DECANOATE",
  "ENANTHATE",
  "CYPIONATE",
  "UNDECANOATE",
  "PHENYLPROPIONATE",
  "ETHYL SUCCINATE",
  "ETHYLSUCCINATE",
  "LYSINE",
  "ARGININE",
  "HYDROBROMIDE",
  "HBR",
];

/**
 * مركبات غير عضوية يُمنع تجريد الملح منها لأن الملح جزء أساسي من هويتها السريرية
 */
const PROTECTED_SALT_COMPOUNDS = new Set<string>([
  "SODIUM CHLORIDE",
  "SODIUM BICARBONATE",
  "SODIUM FLUORIDE",
  "SODIUM BENZOATE",
  "POTASSIUM CHLORIDE",
  "POTASSIUM NITRATE",
  "POTASSIUM CITRATE",
  "CALCIUM CARBONATE",
  "CALCIUM CITRATE",
  "CALCIUM GLUCONATE",
  "CALCIUM CHLORIDE",
  "MAGNESIUM HYDROXIDE",
  "MAGNESIUM SULFATE",
  "MAGNESIUM OXIDE",
  "MAGNESIUM CARBONATE",
  "ALUMINIUM HYDROXIDE",
  "ALUMINUM HYDROXIDE",
  "FERROUS SULFATE",
  "FERROUS GLUCONATE",
  "FERROUS FUMARATE",
  "LITHIUM CARBONATE",
  "ZINC OXIDE",
  "ZINC SULFATE",
  "AMMONIUM CHLORIDE",
]);

/**
 * تنظيف رمز مادة فعالة واحدة من العيارات ودساتير الأدوية والأشكال الصيدلانية المتسربة
 */
export const normalizeIngredientToken = (text: string): string => {
  return text
    .trim()
    .toUpperCase()
    .replace(/[()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .replace(
      /\b(?:BP|USP|EP|PH\.?\s*EUR\.?|TAB|TABS|CAP|CAPS|SYR|AMP|GEL|CREAM)\b/g,
      "",
    )
    .replace(
      /\b\d+(?:[.,\s]\d+)?\s*(?:MG|MCG|UG|G|ML|IU|%|MCG\/ML|MG\/ML)(?=\s|$)/g,
      "",
    )
    .replace(
      /([A-Z]{3,})\d+(?:[.,\s]\d+)?\s*(?:MG|MCG|UG|G|ML|IU|%)?(?=\s|$)/g,
      "$1",
    )
    .replace(/\s+\d+(?:[.,\s]\d+)?$/, "")
    .replace(/\bNA$/, "SODIUM")
    .replace(/\s+/g, " ")
    .replace(/^[.\-_/+,;\s]+|[.\-_/+,;\s]+$/g, "")
    .trim();
};

/**
 * تجريد لاحقة أو بادئة الملح الصيدلاني (مثل HCl / Sodium / Trihydrate) عند الحاجة للمطابقة الاحتياطية
 */
export const stripPharmaceuticalSalt = (token: string): string => {
  const clean = normalizeIngredientToken(token);
  if (!clean || PROTECTED_SALT_COMPOUNDS.has(clean)) {
    return clean;
  }

  let current = clean;
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (const suffix of SALT_SUFFIXES) {
      if (current.endsWith(` ${suffix}`)) {
        const candidate = current.slice(0, -(suffix.length + 1)).trim();
        if (candidate.length >= 3) {
          current = candidate;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  for (const prefix of ["SODIUM ", "POTASSIUM "]) {
    if (current.startsWith(prefix) && !PROTECTED_SALT_COMPOUNDS.has(current)) {
      const candidate = current.slice(prefix.length).trim();
      if (candidate.length >= 4) {
        current = candidate;
      }
    }
  }

  return current;
};

/**
 * تفكيك حقل scientificName إلى قائمة رموز مواد فعالة نظيفة وفريدة
 * يدعم الفواصل (+ / ; , = & ،) وتلاصق الفيتامينات مثل "VIT B1 VIT B12 VIT B6"
 */
export const parseActiveIngredientTokens = (
  scientificName?: string,
): string[] => {
  if (!scientificName) return [];
  const preSplit = scientificName
    .trim()
    .replace(/\s+(?=(?:VIT|VITAMIN)\s+[A-Z0-9]+)/gi, " + ");

  const seen = new Set<string>();
  const tokens: string[] = [];

  for (const rawPart of preSplit.split(/[+/;,=&،]+/)) {
    const clean = normalizeIngredientToken(rawPart);
    if (clean.length >= 2 && !seen.has(clean)) {
      seen.add(clean);
      tokens.push(clean);
    }
  }

  return tokens;
};

/**
 * إرجاع مرشّحي البحث في جدول المرادفات لمادة خام واحدة (الاسم كما هو + المجرّد من الملح)
 */
export const getIngredientLookupCandidates = (token: string): string[] => {
  const clean = normalizeIngredientToken(token);
  if (!clean) return [];
  const stripped = stripPharmaceuticalSalt(clean);
  if (stripped && stripped !== clean) {
    return [clean, stripped];
  }
  return [clean];
};

/**
 * بناء البصمة المعيارية المرتّبة (Canonical Signature) لمجموعة معرّفات مواد فعالة
 * تطابق عمود canonical_signature المفهرس في syria_catalog.db
 */
export const buildCanonicalSignature = (
  ingredientIds: Iterable<string>,
): string => {
  const unique = Array.from(
    new Set(
      Array.from(ingredientIds)
        .map((id) => id.trim())
        .filter((id) => id.length > 0),
    ),
  );
  unique.sort();
  return unique.join("+");
};

/**
 * مقارنة مجموعتَي مواد فعالة نصياً بعد التطبيع وتجريد الأملاح (كبديل سريع عند عدم توفر SQLite)
 */
export const getSaltStrippedIngredientSet = (
  scientificName?: string,
): string[] => {
  const tokens = parseActiveIngredientTokens(scientificName);
  const unique = new Set<string>();
  for (const tok of tokens) {
    const stripped = stripPharmaceuticalSalt(tok);
    if (stripped.length >= 2) {
      unique.add(stripped);
    }
  }
  return Array.from(unique).sort();
};
