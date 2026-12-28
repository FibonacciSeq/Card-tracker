import type { components } from "../../../contracts/schema";

type Schemas = components["schemas"];

export type Shop = Schemas["ShopOut"];
export type ShopSearch = Schemas["ShopSearchOut"];
export type Money = Schemas["Money"];
export type Card = Schemas["CardOut"];
export type StockItem = Schemas["StockItemOut"];
export type StockList = Schemas["StockListOut"];
export type Reservation = Schemas["ReservationOut"];
export type ReservationCreate = Schemas["ReservationCreate"];
export type ReservationCancel = Schemas["ReservationCancelIn"];
export type CancellationReason = ReservationCancel["reason"];
export type ReservationLine = Schemas["ReservationLineOut"];
export type RestockAlert = Schemas["RestockAlertOut"];
export type RestockAlertCreate = Schemas["RestockAlertCreateIn"];
export type CardRequest = Schemas["CardRequestOut"];
export type CardRequestCreate = Schemas["CardRequestCreateIn"];

/** Card variant values, derived from the generated request schema. */
export type Finish = CardRequestCreate["finish"];
export type Condition = CardRequestCreate["condition"];
export type Customer = Schemas["CustomerIn"];
export type CustomerAccount = Schemas["CustomerOut"];
export type CustomerProfileUpdate = {
  display_name?: string | null;
  phone?: string;
  push_notifications_enabled?: boolean | null;
  email_notifications_enabled?: boolean | null;
  quiet_hours_enabled?: boolean | null;
  notifications_opt_out?: boolean | null;
};
export type ClaimedCounts = Schemas["ClaimedOut"];
export type OtpRequestResult = Schemas["OtpRequestOut"];
export type CustomerToken = Schemas["CustomerTokenOut"];
export type PasswordLogin = Schemas["PasswordLoginIn"];
export type SignupVerify = Schemas["SignupVerifyIn"];
export type PasswordResetVerify = Schemas["PasswordResetVerifyIn"];
export type PasswordChange = Schemas["PasswordChangeIn"];
export type AccountReservation = Schemas["MeReservationSummaryOut"];
export type AccountCardRequest = Schemas["MeCardRequestOut"];
export type AccountRestockAlert = Schemas["MeRestockAlertOut"];
export type AccountNotification = Schemas["MeNotificationOut"];
export type AccountNotificationList = Schemas["MeNotificationListOut"];
export type PushToken = Schemas["PushTokenOut"];
export type PushTokenCreate = Schemas["PushTokenIn"];
export type PushTokenList = Schemas["PushTokenListOut"];
export type FavoriteShopRecord = Schemas["FavoriteShopOut"];
export type FavoriteShopList = Schemas["FavoriteShopListOut"];
export type WishlistItem = Schemas["WishlistItemOut"];
export type WishlistList = Schemas["WishlistListOut"];

export type WantListMatch = Schemas["WantListMatchOut"];
export type WantListMatchRow = Schemas["WantListMatchRowOut"];
export type WantListCandidate = Schemas["WantListCandidateOut"];
export type ShopCardMatches = Schemas["ShopCardMatchesOut"];
export type WantListAvailability = Schemas["WantListAvailabilityOut"];
export type WantListCardAvailability = Schemas["WantListCardAvailabilityOut"];
export type WantListShopStock = Schemas["WantListShopStockOut"];

export type StockSort = "relevance" | "name" | "price_asc" | "price_desc" | "newest";

/** Card-specific filters shared by the search field and the filter sheet. */
export type StockFilters = {
  setCode?: string;
  rarity?: string;
  finish?: Finish;
  condition?: Condition;
  language?: string;
  colors?: string[];
  cmcMin?: number;
  cmcMax?: number;
  typeLine?: string;
  minPriceMinor?: number;
  maxPriceMinor?: number;
};

export type StockQuery = StockFilters & {
  query?: string;
  sort?: StockSort;
  availableOnly?: boolean;
  cursor?: string | null;
  limit?: number;
};

export type FacetValue = Schemas["FacetValueOut"];
export type Facets = Schemas["FacetsOut"];

export type SavedReservation = Omit<Reservation, "access_token">;

export type CartLine = {
  stockId: string;
  quantity: number;
  item: StockItem;
};
