import {
  CartItemEntity,
  DrugInteractionAlert,
  MarketCatalogItemEntity,
  ProductEntity,
} from "../../domain/entities";
import {
  buildCanonicalSignature,
  getSaltStrippedIngredientSet,
  parseActiveIngredientTokens,
  stripPharmaceuticalSalt,
} from "../../domain/utils/ingredientNormalizer";
import { MarketCatalogService } from "../../infrastructure/db/MarketCatalogService";
import { DrugInteractionsService } from "../../infrastructure/db/DrugInteractionsService";

export class ClinicalDecisionUseCase {
  /**
   * تفكيك وتطبيع المواد الفعالة مع تجريد الأملاح الصيدلانية
   */
  public static parseActiveIngredients(scientificName?: string): string[] {
    return getSaltStrippedIngredientSet(scientificName);
  }

  /**
   * كشف تكرار نفس المادة الفعالة بين أصناف السلة (يُستخدم كاحتياطي خفيف في وضع المتصفح فقط)
   */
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
        id: `DUP-${ingredient}-${matchedProducts
          .map((p) => p.id)
          .sort()
          .join("-")}`,
        drugAName: first.name,
        drugBName: second.name,
        scientificA: ingredient,
        scientificB: ingredient,
        severity: "MODERATE",
        alertType: "DUPLICATE_INGREDIENT",
        description: `تكرار المادة الفعالة (${ingredient}) في أكثر من صنف داخل السلة (${namesList}) قد يعرّض المريض لجرعة زائدة.`,
        recommendation:
          "تأكيد الحاجة للجمع بين الأصناف ومراجعة الجرعة اليومية القصوى للمادة الفعالة قبل الصرف.",
      });
    });

    return alerts;
  }

  /**
   * فحص متزامن خفيف لتكرار المادة الفعالة فقط (عند عدم توفر قاعدة drug_interactions.db)
   */
  public static detectDrugInteractions(
    cart: CartItemEntity[],
  ): DrugInteractionAlert[] {
    const uniqueProductsMap = new Map<string, ProductEntity>();
    for (const item of cart) {
      uniqueProductsMap.set(item.product.id, item.product);
    }
    const products = Array.from(uniqueProductsMap.values());
    if (products.length < 2) return [];

    return this.detectTherapeuticDuplication(products);
  }

  /**
   * الفحص السريري الكامل عبر قاعدة بيانات SQLite (drug_interactions.db)
   * بدون أي قواعد تداخل ثابتة داخل الكود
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
      console.warn(
        "DrugInteractionsService unavailable; falling back to duplicate ingredient check only:",
        err,
      );
    }

    return this.detectTherapeuticDuplication(products);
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
      "مضغوطات",
      "cap",
      "capsules",
      "كبسول",
      "محافظ",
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

  private static sortLocalAlternatives(
    matches: ProductEntity[],
    targetForm: string,
  ): ProductEntity[] {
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

  /**
   * إيجاد البدائل العلمية في المخزون المحلي بشكل متزامن (بالتطبيع وتجريد الأملاح)
   */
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

    return this.sortLocalAlternatives(matches, targetForm);
  }

  /**
   * إيجاد البدائل العلمية في المخزون المحلي باستخدام المرادفات الموحّدة في drug_interactions.db
   * يطابق تلقائياً المرادفات (مثل Paracetamol / Acetaminophen أو Amoxycillin / Amoxicillin)
   */
  public static async findAlternativesAsync(
    targetProduct: ProductEntity,
    allProducts: ProductEntity[],
  ): Promise<ProductEntity[]> {
    if (!DrugInteractionsService.isAvailable()) {
      return this.findAlternatives(targetProduct, allProducts);
    }

    const targetTokens = parseActiveIngredientTokens(
      targetProduct.scientificName,
    );
    if (targetTokens.length === 0) {
      return this.findAlternatives(targetProduct, allProducts);
    }

    // تجميع كافة الرموز الفريدة في استعلام واحد مجمّع
    const allTokensSet = new Set<string>(targetTokens);
    const tokensByProductId = new Map<string, string[]>();

    for (const p of allProducts) {
      if (p.id === targetProduct.id) continue;
      const toks = parseActiveIngredientTokens(p.scientificName);
      if (toks.length === 0) continue;
      tokensByProductId.set(p.id, toks);
      for (const t of toks) allTokensSet.add(t);
    }

    const resolvedMap = await DrugInteractionsService.resolveIngredients(
      Array.from(allTokensSet),
    );

    const toSignature = (tokens: string[]): string => {
      const ids = tokens.map((tok) => {
        const prof = resolvedMap.get(tok);
        if (prof) return prof.ingredientId;
        return `RAW_${stripPharmaceuticalSalt(tok) || tok}`;
      });
      return buildCanonicalSignature(ids);
    };

    const targetSig = toSignature(targetTokens);
    if (!targetSig) {
      return this.findAlternatives(targetProduct, allProducts);
    }

    const matches = allProducts.filter((p) => {
      if (p.id === targetProduct.id) return false;
      const toks = tokensByProductId.get(p.id);
      if (!toks || toks.length === 0) return false;
      return toSignature(toks) === targetSig;
    });

    const targetForm = this.extractFormToken(targetProduct.name);
    return this.sortLocalAlternatives(matches, targetForm);
  }

  /**
   * إيجاد البدائل العلمية في كتالوج السوق السوري (syria_catalog.db)
   * 1) يبدأ بالبحث المفهرس المباشر عبر canonical_signature (<2ms)
   * 2) يعود تلقائياً لبحث FTS5 المطبّع للأصناف غير المفهرسة
   */
  public static async findMarketAlternatives(
    targetProduct: ProductEntity,
    limit = 15,
  ): Promise<MarketCatalogItemEntity[]> {
    if (!MarketCatalogService.isAvailable()) {
      return [];
    }

    const targetForm = this.extractFormToken(targetProduct.name);

    // 1. المسار المفهرس السريع عبر canonical_signature
    let canonicalSig: string | null = null;
    if (targetProduct.catalogSourceId) {
      canonicalSig = await MarketCatalogService.getCanonicalSignatureBySourceId(
        targetProduct.catalogSourceId,
      );
    }

    if (!canonicalSig && DrugInteractionsService.isAvailable()) {
      const resolved = await DrugInteractionsService.resolveCanonicalSignature(
        targetProduct.scientificName,
      );
      if (resolved?.isComplete && resolved.signature) {
        canonicalSig = resolved.signature;
      }
    }

    if (canonicalSig) {
      const indexedMatches =
        await MarketCatalogService.findByCanonicalSignature(canonicalSig, {
          excludeSourceId: targetProduct.catalogSourceId,
          excludeBarcode: targetProduct.barcode,
          limit: limit * 2,
        });

      if (indexedMatches.length > 0) {
        return indexedMatches
          .sort((a, b) => {
            const aForm = this.extractFormToken(
              `${a.dosageForm} ${a.displayName}`,
            );
            const bForm = this.extractFormToken(
              `${b.dosageForm} ${b.displayName}`,
            );
            const aSame = targetForm && aForm === targetForm ? 1 : 0;
            const bSame = targetForm && bForm === targetForm ? 1 : 0;
            if (bSame !== aSame) return bSame - aSame;
            return a.refSalePrice - b.refSalePrice;
          })
          .slice(0, limit);
      }
    }

    // 2. المسار الاحتياطي عبر FTS5 مع التطبيع وتجريد الأملاح
    const ingredients = this.parseActiveIngredients(
      targetProduct.scientificName,
    );
    const primaryQuery = ingredients[0] || targetProduct.scientificName.trim();
    if (!primaryQuery) {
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
          return (
            itemIngredients.length === ingredients.length &&
            ingredients.every((ing) => itemIngredients.includes(ing))
          );
        }
        return true;
      })
      .slice(0, limit);
  }
}
