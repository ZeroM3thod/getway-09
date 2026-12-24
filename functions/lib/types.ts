export interface KVNamespaceLike {
  get(key: string, options?: { type?: 'text' | 'json' }): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface CloudflareEnv {
  PAYMENT_API_BASE_URL?: string;
  PAYMENT_MERCHANT_NO?: string;
  PAYMENT_SIGN_TYPE?: string;
  PAYMENT_SIGNING_KEY?: string;
  PAYMENT_RSA_PRIVATE_KEY?: string;
  PAYMENT_RSA_SYSTEM_PUBLIC_KEY?: string;
  PAYMENT_CALLBACK_BASE_URL?: string;
  WALLET_KV?: KVNamespaceLike;
}

export interface PagesContext {
  request: Request;
  env: CloudflareEnv;
  params: { path?: string | string[] };
}
