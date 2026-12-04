import {
  CartItemEntity,
  DrugInteractionAlert,
  MarketCatalogItemEntity,
  ProductEntity,
} from "../../domain/entities";
import { MarketCatalogService } from "../../infrastructure/db/MarketCatalogService";
import { DrugInteractionsService } from "../../infrastructure/db/DrugInteractionsService";

export interface InteractionRule {
  id: string;
  ingredientA: string;
  ingredientB: string;
  severity: "HIGH" | "MODERATE";
  description: string;
  recommendation: string;
}

const CLINICAL_INTERACTION_RULES: InteractionRule[] = [
  {
    id: "INT-WARFARIN-ASPIRIN",
    ingredientA: "WARFARIN",
    ingredientB: "ACETYLSALICYLIC ACID",
    severity: "HIGH",
    description:
      "خطر نزيف حاد ومهدد للحياة! الجمع بين الوارفارين والأسبرين يضاعف تميع الدم ويثبط الصفائح الدموية.",
    recommendation:
      "يمنع الصرف المشترك إلا بتأكيد مباشر من الطبيب المعالج ومتابعة دقيقة لمؤشر السيولة (INR).",
  },
  {
    id: "INT-WARFARIN-NSAID",
    ingredientA: "WARFARIN",
    ingredientB: "IBUPROFEN",
    severity: "HIGH",
    description:
      "تداخل دوائي خطير: الإيبوبروفين يزيد بشكل كبير من خطر النزيف المعدي المعوي عند مشاركته مع الوارفارين.",
    recommendation:
      "يُنصح بتجنب الإيبوبروفين ومراجعة الطبيب لاختيار بديل أكثر أماناً.",
  },
  {
    id: "INT-WARFARIN-DICLOFENAC",
    ingredientA: "WARFARIN",
    ingredientB: "DICLOFENAC",
    severity: "HIGH",
    description:
      "خطر مرتفع للنزيف الهضمي وتقلب استجابة مضاد التخثر عند الجمع بين الوارفارين والديكلوفيناك.",
    recommendation:
      "مراجعة الطبيب المعالج قبل الصرف ومراقبة علامات النزيف بدقة.",
  },
  {
    id: "INT-VIAGRA-NITRATES",
    ingredientA: "SILDENAFIL",
    ingredientB: "ISOSORBIDE DINITRATE",
    severity: "HIGH",
    description:
      "مضاد استطباب قطعي! الجمع بين السيلدينافيل وموسعات الشرايين التاجية (النيترات) قد يسبب هبوطاً حاداً وخطيراً في ضغط الدم.",
    recommendation:
      "إيقاف صرف أحد الصنفين فوراً وتنبيه المريض لعدم استخدامهما خلال 24-48 ساعة.",
  },
  {
    id: "INT-VIAGRA-NITROGLYCERIN",
    ingredientA: "SILDENAFIL",
    ingredientB: "NITROGLYCERIN",
    severity: "HIGH",
    description:
      "مضاد استطباب قطعي! مشاركة السيلدينافيل مع النيتروجليسرين قد تؤدي لهبوط ضغط شديد ومهدد للحياة.",
    recommendation: "يمنع الصرف المشترك تماماً ومراجعة الطبيب فوراً.",
  },
  {
    id: "INT-CNS-DEPRESSANTS-1",
    ingredientA: "PREGABALIN",
    ingredientB: "ALPRAZOLAM",
    severity: "HIGH",
    description:
      "تثبيط مضاعف للجهاز العصبي المركزي والتنفس عند الجمع بين البريجابالين والألبرازولام.",
    recommendation:
      "التحقق من الوصفة الطبية وتنبيه المريض من النعاس الشديد وتثبيط التنفس.",
  },
  {
    id: "INT-CNS-TRAMADOL-XANAX",
    ingredientA: "TRAMADOL",
    ingredientB: "ALPRAZOLAM",
    severity: "HIGH",
    description:
      "تحذير خطير: الجمع بين الترامادول والألبرازولام قد يؤدي إلى تثبيط تنفسي حاد أو نعاس عميق.",
    recommendation:
      "مراجعة الطبيب المختص قبل الصرف وتوثيق الوصفة والجرعات بدقة.",
  },
  {
    id: "INT-CNS-TRAMADOL-LYRICA",
    ingredientA: "TRAMADOL",
    ingredientB: "PREGABALIN",
    severity: "MODERATE",
    description:
      "زيادة ملحوظة في الدوار والنعاس واضطراب التركيز الحركي عند الجمع بين الترامادول والبريجابالين.",
    recommendation:
      "تنبيه المريض بعدم قيادة المركبات أو تشغيل الآلات والالتزام بالجرعة المحددة.",
  },
  {
    id: "INT-SSRI-TRAMADOL",
    ingredientA: "TRAMADOL",
    ingredientB: "FLUOXETINE",
    severity: "HIGH",
    description:
      "ارتفاع خطر متلازمة السيروتونين وزيادة احتمال حدوث نوبات اختلاج عند مشاركة الترامادول مع مضادات الاكتئاب SSRIs.",
    recommendation:
      "مراجعة الطبيب المعالج قبل الصرف وتنبيه المريض لأعراض فرط السيروتونين.",
  },
  {
    id: "INT-SERTRALINE-TRAMADOL",
    ingredientA: "TRAMADOL",
    ingredientB: "SERTRALINE",
    severity: "HIGH",
    description:
      "احتمال حدوث متلازمة السيروتونين أو انخفاض عتبة الاختلاج عند الجمع بين الترامادول والسيرترالين.",
    recommendation:
      "تأكيد الصرف من الطبيب المعالج وتنبيه المريض من أي أعراض عصبية أو قلبية.",
  },
  {
    id: "INT-ASPIRIN-IBUPROFEN",
    ingredientA: "ACETYLSALICYLIC ACID",
    ingredientB: "IBUPROFEN",
    severity: "MODERATE",
    description:
      "الإيبوبروفين قد يقلل من الفعالية القلبية الوقائية للأسبرين ويزيد من خطر تهيج المعدة.",
    recommendation:
      "استشارة الطبيب أو الصيدلي لتنظيم توقيت الجرعات واختيار بديل مناسب للمعدة.",
  },
  {
    id: "INT-CLARITHROMYCIN-ATORVASTATIN",
    ingredientA: "CLARITHROMYCIN",
    ingredientB: "ATORVASTATIN",
    severity: "MODERATE",
    description:
      "الكلاريثروميسين قد يرفع تركيز الأتورفاستاتين في الدم ويزيد من خطر آلام أو اعتلال العضلات.",
    recommendation:
      "مراجعة الطبيب لتعديل الجرعة أو إيقاف الستاتين مؤقتاً خلال فترة العلاج بالمضاد الحيوي.",
  },
  {
    id: "INT-CIPROFLOXACIN-IRON",
    ingredientA: "CIPROFLOXACIN",
    ingredientB: "FERROUS SULFATE",
    severity: "MODERATE",
    description:
      "أملاح الحديد تقلل من امتصاص السيبروفلوكساسين وتضعف فعاليته العلاجية.",
    recommendation: "الفصل الزمني بين الجرعتين بساعتين على الأقل.",
  },
  {
    id: "INT-METFORMIN-CONTRAST",
    ingredientA: "METFORMIN",
    ingredientB: "IOHEXOL",
    severity: "HIGH",
    description:
      "خطر الحماض اللبني المرتبط بالميتفورمين عند استخدام المواد الظليلة اليودية.",
    recommendation:
      "إيقاف الميتفورمين وفق البروتوكول الطبي ومراجعة الطبيب قبل الإجراء التشخيصي.",
  },
];

export class ClinicalDecisionUseCase {
  public static parseActiveIngredients(scientificName?: string): string[] {
    if (!scientificName) return [];
    const seen = new Set<string>();
    const result: string[] = [];

    for (const rawPart of scientificName.split("+")) {
      const normalized = rawPart.replace(/\s+/g, " ").trim().toUpperCase();
      if (normalized.length >= 2 && !seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
      }
    }

    return result;
  }

  private static matchesIngredient(
    ingredients: string[],
    targetIngredient: string,
  ): boolean {
    const cleanTarget = targetIngredient.trim().toUpperCase();
    if (!cleanTarget) return false;

    return ingredients.some(
      (ing) =>
        ing === cleanTarget ||
        ing.startsWith(`${cleanTarget} `) ||
        ing.endsWith(` ${cleanTarget}`) ||
        ing.includes(` ${cleanTarget} `),
    );
  }

  public static detectTherapeuticDuplication(
    products: ProductEntity[],
  ): DrugInteractionAlert[] {
    const alerts: DrugInteractionAlert[] = [];
    const productsByIngredient = new Map<string, ProductEntity[]>();

    for (const product of products) {
      const ingredients = this.parseActiveIngredients(product.scientificName);
      for (const ing of ingredients) {
        const existing = productsByIngredient.get(ing) || [];
        if (!existing.some((p) => p.id === product.id)) {
          existing.push(product);
          productsByIngredient.set(ing, existing);
        }
      }
    }

    productsByIngredient.forEach((matchedProducts, ingredient) => {
      if (matchedProducts.length < 2) return;

      const first = matchedProducts[0];
      const second = matchedProducts[1];
      const namesList = matchedProducts.map((p) => p.name).join(" + ");

      alerts.push({
        id: `DUP-${ingredient}-${matchedProducts.map((p) => p.id).join("-")}`,
        drugAName: first.name,
        drugBName: second.name,
        scientificA: ingredient,
        scientificB: ingredient,
        severity: "MODERATE",
        description: `تكرار المادة الفعالة (${ingredient}) في أكثر من صنف داخل السلة (${namesList}) قد يعرّض المريض لجرعة زائدة.`,
        recommendation:
          "تأكيد الحاجة للجمع بين الأصناف ومراجعة الجرعة اليومية القصوى للمادة الفعالة قبل الصرف.",
      });
    });

    return alerts;
  }

  /**
   * فحص متزامن احتياطي (يُستخدم في المتصفح أو كـ Fallback فوري)
   */
  public static detectDrugInteractions(
    cart: CartItemEntity[],
  ): DrugInteractionAlert[] {
    const alerts: DrugInteractionAlert[] = [];
    const seenAlertKeys = new Set<string>();

    const uniqueProductsMap = new Map<string, ProductEntity>();
    for (const item of cart) {
      uniqueProductsMap.set(item.product.id, item.product);
    }
    const products = Array.from(uniqueProductsMap.values());
    if (products.length < 2) return alerts;

    for (const dupAlert of this.detectTherapeuticDuplication(products)) {
      if (!seenAlertKeys.has(dupAlert.id)) {
        seenAlertKeys.add(dupAlert.id);
        alerts.push(dupAlert);
      }
    }

    const ingredientsByProduct = products.map((p) => ({
      product: p,
      ingredients: this.parseActiveIngredients(p.scientificName),
    }));

    for (let i = 0; i < ingredientsByProduct.length; i++) {
      for (let j = i + 1; j < ingredientsByProduct.length; j++) {
        const entryA = ingredientsByProduct[i];
        const entryB = ingredientsByProduct[j];

        for (const rule of CLINICAL_INTERACTION_RULES) {
          const forward =
            this.matchesIngredient(entryA.ingredients, rule.ingredientA) &&
            this.matchesIngredient(entryB.ingredients, rule.ingredientB);
          const reverse =
            this.matchesIngredient(entryA.ingredients, rule.ingredientB) &&
            this.matchesIngredient(entryB.ingredients, rule.ingredientA);

          if (forward || reverse) {
            const pairKey = `${rule.id}-${[entryA.product.id, entryB.product.id].sort().join("-")}`;
            if (!seenAlertKeys.has(pairKey)) {
              seenAlertKeys.add(pairKey);
              alerts.push({
                id: pairKey,
                drugAName: entryA.product.name,
                drugBName: entryB.product.name,
                scientificA: entryA.product.scientificName,
                scientificB: entryB.product.scientificName,
                severity: rule.severity,
                description: rule.description,
                recommendation: rule.recommendation,
              });
            }
          }
        }
      }
    }

    return alerts;
  }

  /**
   * الفحص الكامل عبر قاعدة بيانات SQLite (drug_interactions.db) مع Fallback تلقائي
   */
  public static async detectDrugInteractionsAsync(
    cart: CartItemEntity[],
  ): Promise<DrugInteractionAlert[]> {
    const uniqueProductsMap = new Map<string, ProductEntity>();
    for (const item of cart) {
      uniqueProductsMap.set(item.product.id, item.product);
    }
    const products = Array.from(uniqueProductsMap.values());
    if (products.length < 2) return [];

    try {
      const dbAlerts = await DrugInteractionsService.evaluateProducts(products);
      if (dbAlerts !== null) {
        return dbAlerts;
      }
    } catch (err) {
      console.warn("Fallback to built-in interaction rules:", err);
    }

    return this.detectDrugInteractions(cart);
  }

  /**
   * فحص مباشر لتعارض دواء معين مع دواء ثانٍ
   */
  public static async checkDrugPairInteraction(
    drugA: ProductEntity,
    drugB: ProductEntity,
  ): Promise<DrugInteractionAlert[]> {
    if (drugA.id === drugB.id) return [];
    const fakeCart: CartItemEntity[] = [
      {
        cartKey: `${drugA.id}-pack`,
        product: drugA,
        unit: "pack",
        qty: 1,
        unitPrice: drugA.packPrice,
        isControlled: drugA.isControlled,
      },
      {
        cartKey: `${drugB.id}-pack`,
        product: drugB,
        unit: "pack",
        qty: 1,
        unitPrice: drugB.packPrice,
        isControlled: drugB.isControlled,
      },
    ];
    return this.detectDrugInteractionsAsync(fakeCart);
  }

  private static extractFormToken(text: string): string {
    const lower = (text || "").toLowerCase();
    const tokens = [
      "tab",
      "tablets",
      "أقراص",
      "اقراص",
      "cap",
      "capsules",
      "كبسول",
      "syr",
      "syrup",
      "شراب",
      "susp",
      "suspension",
      "معلق",
      "معلّق",
      "amp",
      "أمبول",
      "امبول",
      "vial",
      "فيال",
      "drop",
      "drops",
      "قطرة",
      "cream",
      "كريم",
      "oint",
      "ointment",
      "مرهم",
      "gel",
      "جل",
      "spray",
      "بخاخ",
      "supp",
      "تحاميل",
    ];
    return tokens.find((t) => lower.includes(t)) || "";
  }

  public static findAlternatives(
    targetProduct: ProductEntity,
    allProducts: ProductEntity[],
  ): ProductEntity[] {
    const targetIngredients = this.parseActiveIngredients(
      targetProduct.scientificName,
    );
    const targetRawSci = targetProduct.scientificName.trim().toLowerCase();
    const targetForm = this.extractFormToken(targetProduct.name);

    const matches = allProducts.filter((p) => {
      if (p.id === targetProduct.id) return false;
      const candidateIngredients = this.parseActiveIngredients(
        p.scientificName,
      );

      if (targetIngredients.length > 0 && candidateIngredients.length > 0) {
        return (
          targetIngredients.length === candidateIngredients.length &&
          targetIngredients.every((ing) => candidateIngredients.includes(ing))
        );
      }

      return (
        Boolean(targetRawSci) &&
        p.scientificName.trim().toLowerCase() === targetRawSci
      );
    });

    return matches.sort((a, b) => {
      const aHasStock = a.stockPacks > 0 || a.stockLooseStrips > 0 ? 1 : 0;
      const bHasStock = b.stockPacks > 0 || b.stockLooseStrips > 0 ? 1 : 0;
      if (bHasStock !== aHasStock) return bHasStock - aHasStock;

      const aSameForm =
        targetForm && this.extractFormToken(a.name) === targetForm ? 1 : 0;
      const bSameForm =
        targetForm && this.extractFormToken(b.name) === targetForm ? 1 : 0;
      if (bSameForm !== aSameForm) return bSameForm - aSameForm;

      return a.name.localeCompare(b.name);
    });
  }

  public static async findMarketAlternatives(
    targetProduct: ProductEntity,
    limit = 15,
  ): Promise<MarketCatalogItemEntity[]> {
    const ingredients = this.parseActiveIngredients(
      targetProduct.scientificName,
    );
    const primaryQuery = ingredients[0] || targetProduct.scientificName.trim();
    if (!primaryQuery || !MarketCatalogService.isAvailable()) {
      return [];
    }

    const results = await MarketCatalogService.search(primaryQuery, limit * 2);
    return results
      .filter((item) => {
        if (
          targetProduct.catalogSourceId &&
          item.sourceId === targetProduct.catalogSourceId
        ) {
          return false;
        }
        if (
          targetProduct.barcode &&
          item.primaryBarcode === targetProduct.barcode
        ) {
          return false;
        }
        if (ingredients.length > 0) {
          const itemIngredients = this.parseActiveIngredients(
            item.scientificName,
          );
          return ingredients.every((ing) => itemIngredients.includes(ing));
        }
        return true;
      })
      .slice(0, limit);
  }
}
