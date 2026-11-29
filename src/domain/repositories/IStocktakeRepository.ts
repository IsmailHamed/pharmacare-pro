import { StocktakeSessionEntity } from "../entities";

export interface IStocktakeRepository {
  /**
   * جلب جميع جلسات الجرد الفعلي مرتبة من الأحدث إلى الأقدم
   */
  getAllStocktakeSessions(): Promise<StocktakeSessionEntity[]>;

  /**
   * جلب جلسة جرد محددة بواسطة المعرّف
   */
  getStocktakeSessionById(id: string): Promise<StocktakeSessionEntity | null>;

  /**
   * حفظ أو تحديث جلسة جرد (مع إدراجها في طابور المزامنة)
   */
  upsertStocktakeSession(session: StocktakeSessionEntity): Promise<void>;

  /**
   * حذف جلسة جرد غير معتمدة
   */
  deleteStocktakeSession(id: string): Promise<void>;
}
