import { DrugInteractionAlert, ProductEntity } from "../../domain/entities";
import { interactionsSqliteRaw, isTauriDesktop } from "./connection";

interface AliasLookupRow {
  alias_name: string;
  ingredient_id: string;
  canonical_name: string;
  arabic_name: string;
}

interface ClassLookupRow {
  ingredient_id: string;
  class_code: string;
  class_label_ar: string;
}

interface InteractionRuleRow {
  rule_id: string;
  entity_a_type: "INGREDIENT" | "CLASS";
  entity_a_code: string;
  entity_b_type: "INGREDIENT" | "CLASS";
  entity_b_code: string;
  severity: "CONTRAINDICATED" | "HIGH" | "MODERATE" | "MINOR";
  mechanism_ar: string;
  description_ar: string;
  recommendation_ar: string;
}

export interface ResolvedIngredientProfile {
  rawName: string;
  ingredientId: string;
  canonicalName: string;
  arabicName: string;
  classCodes: string[];
}

export type ResolvedIngredientMap = Map<string, ResolvedIngredientProfile>;
type IngredientIdSet = Set<string>;

interface ProductClinicalProfile {
  product: ProductEntity;
  ingredientIds: Set<string>;
  classCodes: Set<string>;
  classIngredients: Map<string, IngredientIdSet>;
  canonicalNames: Map<string, string>;
}

const resolvedProfileCache = new Map<
  string,
  ResolvedIngredientProfile | null
>();

const normalizeIngredientToken = (text: string): string => {
  return (
    text
      .trim()
      .toUpperCase()
      .replace(/\s+/g, " ")
      // إزالة اختصارات دساتير الأدوية
      .replace(/\b(?:BP|USP|EP|PH\.?\s*EUR\.?)\b/g, "")
      // إزالة العيارات والنسب المئوية المنفصلة
      .replace(/\b\d+(?:[.,\s]\d+)?\s*(?:MG|MCG|UG|G|ML|IU|%)(?=\s|$)/g, "")
      // إزالة العيارات الملتصقة بنهاية اسم مكوّن من 3 أحرف على الأقل (لحماية VIT B12 / VIT D3)
      .replace(
        /([A-Z]{3,})\d+(?:[.,\s]\d+)?\s*(?:MG|MCG|UG|G|ML|IU|%)?(?=\s|$)/g,
        "$1",
      )
      // إزالة الأرقام المنفصلة في نهاية النص مثل FUROSEMIDE 80 أو DEXAMETHASONE 0 5
      .replace(/\s+\d+(?:[.,\s]\d+)?$/, "")
      // توحيد اختصار الصوديوم NA في نهاية الاسم
      .replace(/\bNA$/, "SODIUM")
      .replace(/\s+/g, " ")
      .trim()
  );
};

const parseRawIngredients = (scientificName?: string): string[] => {
  if (!scientificName) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of scientificName.split("+")) {
    const clean = normalizeIngredientToken(part);
    if (clean.length >= 2 && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
};

const mapSeverityToAlertLevel = (
  severity: InteractionRuleRow["severity"],
): "HIGH" | "MODERATE" => {
  if (severity === "CONTRAINDICATED" || severity === "HIGH") {
    return "HIGH";
  }
  return "MODERATE";
};

export const DrugInteractionsService = {
  isAvailable(): boolean {
    return isTauriDesktop() && interactionsSqliteRaw !== null;
  },

  /**
   * تحويل مجموعة من المواد الفعالة الخام إلى معرّفاتها الموحّدة ومجموعاتها الدوائية من SQLite
   */
  async resolveIngredients(
    rawIngredientNames: string[],
  ): Promise<ResolvedIngredientMap> {
    const result: ResolvedIngredientMap = new Map();
    if (!this.isAvailable() || !interactionsSqliteRaw) return result;

    const uncachedSet = new Set<string>();
    for (const raw of rawIngredientNames) {
      const key = normalizeIngredientToken(raw);
      if (!key) continue;
      if (resolvedProfileCache.has(key)) {
        const cached = resolvedProfileCache.get(key);
        if (cached) result.set(key, cached);
      } else {
        uncachedSet.add(key);
      }
    }

    const uncached = Array.from(uncachedSet);
    if (uncached.length === 0) return result;

    const placeholders = uncached.map(() => "?").join(", ");
    const aliasRows = await interactionsSqliteRaw.select<AliasLookupRow[]>(
      `
      SELECT a.alias_name, i.ingredient_id, i.canonical_name, i.arabic_name
      FROM ingredient_aliases a
      INNER JOIN ingredients i ON i.ingredient_id = a.ingredient_id
      WHERE a.alias_name IN (${placeholders})
      `,
      uncached,
    );

    const ingredientIds = Array.from(
      new Set(aliasRows.map((r) => r.ingredient_id)),
    );

    const classesByIng = new Map<string, string[]>();
    if (ingredientIds.length > 0) {
      const ingPlaceholders = ingredientIds.map(() => "?").join(", ");
      const classRows = await interactionsSqliteRaw.select<ClassLookupRow[]>(
        `
        SELECT ingredient_id, class_code, class_label_ar
        FROM ingredient_classes
        WHERE ingredient_id IN (${ingPlaceholders})
        `,
        ingredientIds,
      );

      for (const crow of classRows) {
        const list = classesByIng.get(crow.ingredient_id) || [];
        list.push(crow.class_code);
        classesByIng.set(crow.ingredient_id, list);
      }
    }

    const foundAliases = new Set<string>();
    for (const arow of aliasRows) {
      const key = arow.alias_name.toUpperCase();
      foundAliases.add(key);
      const profile: ResolvedIngredientProfile = {
        rawName: key,
        ingredientId: arow.ingredient_id,
        canonicalName: arow.canonical_name,
        arabicName: arow.arabic_name,
        classCodes: classesByIng.get(arow.ingredient_id) || [],
      };
      resolvedProfileCache.set(key, profile);
      result.set(key, profile);
    }

    for (const missingKey of uncached) {
      if (!foundAliases.has(missingKey)) {
        resolvedProfileCache.set(missingKey, null);
      }
    }

    return result;
  },

  /**
   * فحص التعارضات وتكرار المواد الفعالة بين قائمة من الأدوية عبر SQLite
   */
  async evaluateProducts(
    products: ProductEntity[],
  ): Promise<DrugInteractionAlert[] | null> {
    if (!this.isAvailable() || !interactionsSqliteRaw) {
      return null;
    }

    if (products.length < 2) return [];

    const allRawIngredients: string[] = [];
    const productRawMap = new Map<string, string[]>();

    for (const prod of products) {
      const raws = parseRawIngredients(prod.scientificName);
      productRawMap.set(prod.id, raws);
      allRawIngredients.push(...raws);
    }

    const resolvedMap = await this.resolveIngredients(allRawIngredients);

    const profiles: ProductClinicalProfile[] = products.map((product) => {
      const raws = productRawMap.get(product.id) || [];
      const ingredientIds = new Set<string>();
      const classCodes = new Set<string>();
      const classIngredients = new Map<string, IngredientIdSet>();
      const canonicalNames = new Map<string, string>();

      for (const raw of raws) {
        const resolved = resolvedMap.get(raw);
        if (resolved) {
          ingredientIds.add(resolved.ingredientId);
          canonicalNames.set(resolved.ingredientId, resolved.canonicalName);
          for (const cc of resolved.classCodes) {
            classCodes.add(cc);
            const ingSet = classIngredients.get(cc) || new Set<string>();
            ingSet.add(resolved.ingredientId);
            classIngredients.set(cc, ingSet);
          }
        } else {
          // الاحتفاظ بالمادة غير المدرجة في القاعدة لكشف التكرار
          ingredientIds.add(`RAW_${raw}`);
          canonicalNames.set(`RAW_${raw}`, raw);
        }
      }

      return {
        product,
        ingredientIds,
        classCodes,
        classIngredients,
        canonicalNames,
      };
    });

    const allCodesSet = new Set<string>();
    for (const prof of profiles) {
      prof.ingredientIds.forEach((id) => {
        if (!id.startsWith("RAW_")) allCodesSet.add(id);
      });
      prof.classCodes.forEach((cc) => allCodesSet.add(cc));
    }

    const allCodes = Array.from(allCodesSet);
    let candidateRules: InteractionRuleRow[] = [];

    if (allCodes.length > 0) {
      const placeholders = allCodes.map(() => "?").join(", ");
      candidateRules = await interactionsSqliteRaw.select<InteractionRuleRow[]>(
        `
        SELECT *
        FROM interaction_rules
        WHERE entity_a_code IN (${placeholders})
          AND entity_b_code IN (${placeholders})
        `,
        [...allCodes, ...allCodes],
      );
    }

    const alerts: DrugInteractionAlert[] = [];
    const seenKeys = new Set<string>();

    // 1. فحص تكرار نفس المادة الفعالة (حتى لو اختلف الاسم التجاري أو الملح)
    const productsByIngId = new Map<
      string,
      { canonical: string; items: ProductEntity[] }
    >();

    for (const prof of profiles) {
      prof.ingredientIds.forEach((ingId) => {
        const entry = productsByIngId.get(ingId) || {
          canonical: prof.canonicalNames.get(ingId) || ingId,
          items: [],
        };
        if (!entry.items.some((p) => p.id === prof.product.id)) {
          entry.items.push(prof.product);
        }
        productsByIngId.set(ingId, entry);
      });
    }

    productsByIngId.forEach((entry, ingId) => {
      if (entry.items.length < 2) return;
      const alertKey = `DUP-${ingId}-${entry.items
        .map((p) => p.id)
        .sort()
        .join("-")}`;
      if (seenKeys.has(alertKey)) return;
      seenKeys.add(alertKey);

      alerts.push({
        id: alertKey,
        drugAName: entry.items[0].name,
        drugBName: entry.items[1].name,
        scientificA: entry.canonical,
        scientificB: entry.canonical,
        severity: "MODERATE",
        description: `تكرار المادة الفعالة (${entry.canonical}) في أكثر من صنف (${entry.items.map((p) => p.name).join(" + ")}) قد يؤدي لتجاوز الجرعة الآمنة.`,
        recommendation:
          "تأكيد عدم تكرار الجرعة ومراجعة الطبيب أو الصيدلي قبل الصرف.",
      });
    });

    // 2. مطابقة قواعد التداخل المباشرة وبين المجموعات لكل زوج أدوية
    const matchesEntity = (
      prof: ProductClinicalProfile,
      type: "INGREDIENT" | "CLASS",
      code: string,
    ): boolean => {
      if (type === "INGREDIENT") return prof.ingredientIds.has(code);
      return prof.classCodes.has(code);
    };

    for (let i = 0; i < profiles.length; i++) {
      for (let j = i + 1; j < profiles.length; j++) {
        const profA = profiles[i];
        const profB = profiles[j];

        for (const rule of candidateRules) {
          const forward =
            matchesEntity(profA, rule.entity_a_type, rule.entity_a_code) &&
            matchesEntity(profB, rule.entity_b_type, rule.entity_b_code);
          const reverse =
            matchesEntity(profA, rule.entity_b_type, rule.entity_b_code) &&
            matchesEntity(profB, rule.entity_a_type, rule.entity_a_code);

          if (!forward && !reverse) continue;

          // منع ازدواج التنبيه في القواعد المتماثلة (مثل NSAID + NSAID) إذا كان التداخل ناتجاً عن نفس المادة المكررة فقط
          if (
            rule.entity_a_type === "CLASS" &&
            rule.entity_b_type === "CLASS" &&
            rule.entity_a_code === rule.entity_b_code
          ) {
            const ingsA = profA.classIngredients.get(rule.entity_a_code);
            const ingsB = profB.classIngredients.get(rule.entity_b_code);
            const hasDistinctPair =
              ingsA &&
              ingsB &&
              Array.from(ingsA).some((idA) =>
                Array.from(ingsB).some((idB) => idA !== idB),
              );
            if (!hasDistinctPair) continue;
          }

          const pairKey = `${rule.rule_id}-${[profA.product.id, profB.product.id].sort().join("-")}`;
          if (seenKeys.has(pairKey)) continue;
          seenKeys.add(pairKey);

          const prefix =
            rule.severity === "CONTRAINDICATED" ? "⛔ مضاد استطباب قطعي: " : "";

          alerts.push({
            id: pairKey,
            drugAName: profA.product.name,
            drugBName: profB.product.name,
            scientificA: profA.product.scientificName,
            scientificB: profB.product.scientificName,
            severity: mapSeverityToAlertLevel(rule.severity),
            description: `${prefix}${rule.description_ar}`,
            recommendation: rule.recommendation_ar,
          });
        }
      }
    }

    // ترتيب التنبيهات بحيث تظهر عالية الخطورة أولاً
    return alerts.sort((a, b) => {
      if (a.severity === b.severity) return 0;
      return a.severity === "HIGH" ? -1 : 1;
    });
  },
};
