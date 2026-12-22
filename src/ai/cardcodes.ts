// Card payments carry the card network's merchant category code (ISO 18245), e.g. 5411 for a supermarket. Banks send
// it through open banking (Enable Banking's merchant_category_code). Only codes that say clearly what was bought are
// mapped, to Keel's default category names; transfers, cash, financial services and "miscellaneous" codes are not.

const CODES: Record<string, [category: string, what: string]> = {
  '5411': ['Groceries', 'supermarket'], '5422': ['Groceries', 'butcher'], '5441': ['Groceries', 'sweet shop'],
  '5451': ['Groceries', 'dairy shop'], '5462': ['Groceries', 'bakery'], '5499': ['Groceries', 'food shop'],
  '5811': ['Dining out', 'caterer'], '5812': ['Dining out', 'restaurant'], '5813': ['Dining out', 'bar'], '5814': ['Dining out', 'fast food'],
  '4111': ['Transport', 'local transport'], '4112': ['Transport', 'railway'], '4121': ['Transport', 'taxi'], '4131': ['Transport', 'bus'],
  '4784': ['Transport', 'toll'], '4789': ['Transport', 'transport service'], '5533': ['Transport', 'car parts'], '5541': ['Transport', 'fuel station'],
  '5542': ['Transport', 'fuel'], '7523': ['Transport', 'parking'], '7538': ['Transport', 'car repair'],
  '4411': ['Travel', 'cruise'], '4511': ['Travel', 'airline'], '4722': ['Travel', 'travel agency'], '7011': ['Travel', 'hotel'], '7512': ['Travel', 'car rental'],
  '5912': ['Health', 'pharmacy'], '5976': ['Health', 'medical supplies'], '8011': ['Health', 'doctor'], '8021': ['Health', 'dentist'],
  '8031': ['Health', 'osteopath'], '8042': ['Health', 'optometrist'], '8043': ['Health', 'optician'], '8049': ['Health', 'podiatrist'],
  '8062': ['Health', 'hospital'], '8071': ['Health', 'medical lab'], '8099': ['Health', 'medical service'],
  '6300': ['Insurance', 'insurance'],
  '4814': ['Subscriptions', 'phone service'], '4899': ['Subscriptions', 'streaming or TV'], '5815': ['Subscriptions', 'digital media'],
  '5817': ['Subscriptions', 'apps'], '5968': ['Subscriptions', 'subscription'],
  '4900': ['Housing', 'utilities'],
  '5816': ['Leisure', 'games'], '5942': ['Leisure', 'book shop'], '7832': ['Leisure', 'cinema'], '7922': ['Leisure', 'tickets'],
  '7929': ['Leisure', 'live music'], '7932': ['Leisure', 'billiards'], '7933': ['Leisure', 'bowling'], '7941': ['Leisure', 'sports club'],
  '7991': ['Leisure', 'attraction'], '7992': ['Leisure', 'golf'], '7996': ['Leisure', 'amusement park'], '7997': ['Leisure', 'club or gym'],
  '7999': ['Leisure', 'recreation'],
  '5200': ['Shopping', 'home supplies'], '5251': ['Shopping', 'hardware'], '5261': ['Shopping', 'garden centre'], '5310': ['Shopping', 'discount store'],
  '5311': ['Shopping', 'department store'], '5331': ['Shopping', 'variety store'], '5399': ['Shopping', 'general store'],
  '5611': ['Shopping', 'menswear'], '5621': ['Shopping', 'womenswear'], '5641': ['Shopping', 'childrenswear'], '5651': ['Shopping', 'clothing'],
  '5661': ['Shopping', 'shoes'], '5691': ['Shopping', 'clothing'], '5699': ['Shopping', 'apparel'], '5712': ['Shopping', 'furniture'],
  '5719': ['Shopping', 'home furnishing'], '5722': ['Shopping', 'appliances'], '5732': ['Shopping', 'electronics'], '5734': ['Shopping', 'software'],
  '5941': ['Shopping', 'sporting goods'], '5944': ['Shopping', 'jewellery'], '5945': ['Shopping', 'toys'], '5948': ['Shopping', 'luggage'],
  '5964': ['Shopping', 'mail order'], '5977': ['Shopping', 'cosmetics'],
  '5947': ['Gifts', 'gift shop'], '5992': ['Gifts', 'florist'],
  '8398': ['Other expenses', 'charity'], '9311': ['Other expenses', 'tax'], '9399': ['Other expenses', 'government service'],
};

/** The default category a card code points to, and what kind of business it is; null when the code is not clear enough. */
export function categoryForCode(code: string): { category: string; what: string } | null {
  const n = Number(code);
  const range = n >= 3000 && n <= 3299 ? ['Travel', 'airline'] : n >= 3351 && n <= 3441 ? ['Travel', 'car rental'] : n >= 3501 && n <= 3999 ? ['Travel', 'hotel'] : null;
  const hit = CODES[code] ?? range;
  return hit ? { category: hit[0]!, what: hit[1]! } : null;
}
