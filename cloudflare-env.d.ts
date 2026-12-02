declare namespace Cloudflare {
  interface Env {
    BUCKET?: R2Bucket;
    CHECKOUT_MODE?: "test" | "live";
    CHECKOUT_ORIGIN?: string;
    YOOKASSA_SHOP_ID?: string;
    YOOKASSA_SECRET_KEY?: string;
    RECEIPT_MODE?: "seller" | "yookassa";
    RECEIPT_VAT_CODE?: string;
    RECEIPT_SUBJECT?: string;
  }
}
