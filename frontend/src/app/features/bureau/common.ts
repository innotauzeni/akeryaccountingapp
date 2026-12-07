export interface Rate { currencyCode: string; buyRate: number; sellRate: number; inverted: boolean; rateDate: string; today: boolean }
export interface Till { currencyCode: string; accountId: number; account: string; quantity: number; cost: number }
export interface Options {
  baseCurrency: string; currencies: { id: string; name: string }[]; accounts: { id: number; name: string }[];
  idRequiredFrom: number; rates: Rate[]; tills: Till[];
}
export interface Deal {
  id: number; number: string; date: string; direction: 'BUY' | 'SELL'; currencyCode: string; quantity: number; rate: number; inverted: boolean;
  value: number; commission: number; cost: number; profit: number; customerName: string | null; customerIdNumber: string | null;
  status: string; dealer: string; branch: string;
}
