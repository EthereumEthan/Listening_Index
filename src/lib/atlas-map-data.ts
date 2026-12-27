/**
 * Compact 98x38 Natural Earth (110m) world dot-matrix raster generated offline
 * with antimeridian ring unwrapping so high-latitude polygons render cleanly.
 */

export const ATLAS_GRID_COLS = 98;
export const ATLAS_GRID_ROWS = 38;
export const ATLAS_CODE_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJ";

export interface AtlasCountryMeta {
  iso2: string;
  name: string;
  gx: number;
  gy: number;
}

export const ATLAS_COUNTRY_CODES: readonly string[] = ["USA","GBR","KOR","CAN","AUS","JPN","DEU","SWE","FRA","IRL","ISL","NOR","PRI","NLD","COL","FIN","SVK","ITA","JAM","RUS","NZL","ESP","CHN","IND","BRA","MEX","BEL","CHE","GRC","DNK","SEN","CHL","TWN","ISR","ARG","POL","AUT","PRT","UKR","TUR","NGA","ZAF","PHL","IDN","THA"];

export const ATLAS_COUNTRY_META: Record<string, AtlasCountryMeta> = {
  USA: { iso2: "US", name: "United States", gx: 20, gy: 10.9 },
  GBR: { iso2: "GB", name: "United Kingdom", gx: 46.6, gy: 6.6 },
  KOR: { iso2: "KR", name: "South Korea", gx: 82.5, gy: 11.6 },
  CAN: { iso2: "CA", name: "Canada", gx: 17.7, gy: 6 },
  AUS: { iso2: "AU", name: "Australia", gx: 84.3, gy: 29.3 },
  JPN: { iso2: "JP", name: "Japan", gx: 85.4, gy: 11.8 },
  DEU: { iso2: "DE", name: "Germany", gx: 50, gy: 7.5 },
  SWE: { iso2: "SE", name: "Sweden", gx: 51.4, gy: 4.3 },
  FRA: { iso2: "FR", name: "France", gx: 47.7, gy: 8.7 },
  IRL: { iso2: "IE", name: "Ireland", gx: 44.9, gy: 6.8 },
  ISL: { iso2: "IS", name: "Iceland", gx: 42, gy: 3.5 },
  NOR: { iso2: "NO", name: "Norway", gx: 49.6, gy: 4.6 },
  PRI: { iso2: "PR", name: "Puerto Rico", gx: 28.7, gy: 16.9 },
  NLD: { iso2: "NL", name: "Netherlands", gx: 48.6, gy: 7.1 },
  COL: { iso2: "CO", name: "Colombia", gx: 26.6, gy: 20.8 },
  FIN: { iso2: "FI", name: "Finland", gx: 54.2, gy: 4.2 },
  SVK: { iso2: "SK", name: "Slovakia", gx: 52.6, gy: 8.1 },
  ITA: { iso2: "IT", name: "Italy", gx: 50.6, gy: 9.8 },
  JAM: { iso2: "JM", name: "Jamaica", gx: 25.7, gy: 16.9 },
  RUS: { iso2: "RU", name: "Russia", gx: 73.4, gy: 4.6 },
  NZL: { iso2: "NZ", name: "New Zealand", gx: 95.1, gy: 33.8 },
  ESP: { iso2: "ES", name: "Spain", gx: 46.1, gy: 10.5 },
  CHN: { iso2: "CN", name: "China", gx: 75.9, gy: 12 },
  IND: { iso2: "IN", name: "India", gx: 69, gy: 15.8 },
  BRA: { iso2: "BR", name: "Brazil", gx: 33, gy: 26.1 },
  MEX: { iso2: "MX", name: "Mexico", gx: 18.8, gy: 15.3 },
  BEL: { iso2: "BE", name: "Belgium", gx: 48.4, gy: 7.5 },
  CHE: { iso2: "CH", name: "Switzerland", gx: 49.4, gy: 8.7 },
  GRC: { iso2: "GR", name: "Greece", gx: 53.2, gy: 10.9 },
  DNK: { iso2: "DK", name: "Denmark", gx: 49.7, gy: 6 },
  SEN: { iso2: "SN", name: "Senegal", gx: 43.1, gy: 17.9 },
  CHL: { iso2: "CL", name: "Chile", gx: 27.4, gy: 32.1 },
  TWN: { iso2: "TW", name: "Taiwan", gx: 80.6, gy: 15.3 },
  ISR: { iso2: "IL", name: "Israel", gx: 56.8, gy: 13.1 },
  ARG: { iso2: "AR", name: "Argentina", gx: 29.4, gy: 31.8 },
  POL: { iso2: "PL", name: "Poland", gx: 52.4, gy: 7.2 },
  AUT: { iso2: "AT", name: "Austria", gx: 51.1, gy: 8.5 },
  PRT: { iso2: "PT", name: "Portugal", gx: 44.8, gy: 10.8 },
  UKR: { iso2: "UA", name: "Ukraine", gx: 55.8, gy: 8.2 },
  TUR: { iso2: "TR", name: "Turkey", gx: 56.9, gy: 10.9 },
  NGA: { iso2: "NG", name: "Nigeria", gx: 49.5, gy: 19.5 },
  ZAF: { iso2: "ZA", name: "South Africa", gx: 53.5, gy: 30.9 },
  PHL: { iso2: "PH", name: "Philippines", gx: 80.9, gy: 18.4 },
  IDN: { iso2: "ID", name: "Indonesia", gx: 78.7, gy: 22.3 },
  THA: { iso2: "TH", name: "Thailand", gx: 75.1, gy: 17.5 },
};

export const ATLAS_DOT_GRID: readonly string[] = [
  "..............3........333..______________..................................j.....................",
  ".............333..3.33.333......__________............................jjjjjjjjjjj.j...j...........",
  "...0000....3...3333333..33333..._________............bbb..........jjjjjjjjjjjjjjjjjjjjjjjjjj......",
  "...0000003333333333333333..333..._____.............b77ffjjj.jjjjjjj.jjjjjjjjjjjjjjjjjjjjjjjjjjjjjj",
  "..00000003333333333333......33....__..............b77.ffjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj.",
  "...00....333333333333.....33.3...................bb77..jjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj..j.....",
  "...0.......333333333333...33333...............1....7.___jjjjjjjjjjjjjjjjjjjjjjjjjjjjjj.....jj.....",
  "............3333333333333.333333.............911.d66zz__jjjjjjjj_____jjjjjjjjjjjjmmjjjj....j......",
  ".............33333333333333333.33..............8886__gCCCCCjj___________________mmmmjj............",
  ".............000000000000333033................888h_____..jjj.________mmm_______mmmmmj............",
  ".............000000000000000.................lll...h.__...._j.________mmmmmm_mmmmmm_..5...........",
  ".............00000000000000..................Bll.....s.DDDDD_.._____mmmmmmmmmmmm.._...5...........",
  "..............0000000000000..................._____...s...___________mmmmmmmmmmmm...55............",
  "...............pp00000000...................._______.__..___________nmmmmmmmmmmmm.................",
  ".................ppp0......................._________________.______nn_m_nnmmmmmm.................",
  "..................ppp......................______________.____...._nnnnn_n_mmmmmm.................",
  "..................ppp..p.._................_____________________...nnnnn.____.....................",
  "...................ppp_...................._______________.____.....nnn..._II.....................",
  "......................___..................u_______________._.......nn.....I__....................",
  "...........................__..............._____EE___________.......n......__...G................",
  "..........................ee___.............____EEE__________....................GG...............",
  "..........................eee_o__.................___________.............H...._..................",
  ".........................__eoooooo................__________...............H..HH..................",
  ".........................___ooooooooo............._________.................H..H.H.HHHH...........",
  ".........................__ooooooooooo............._______...................HH.......H_..........",
  "..........................__oooooooooo.............________.......................................",
  ".........................._____oooooo..............________.........................4.............",
  "............................___oooooo.............._______.._.....................4444.4..........",
  "............................v___oooo...............______..._...................444444444.........",
  "............................vyy__oo.................___F_..._..................44444444444........",
  "............................yyyyoo.................._FFFF......................44444444444........",
  "............................yyyyoo...................FFF........................4444444444........",
  "............................yyy._...............................................4.....444......k..",
  "...........................vyyyy.......................................................44.......k.",
  "...........................vyy..........................................................4......k..",
  "...........................vy.................................................................k...",
  "...........................vy.....................................................................",
  "...........................vy.....................................................................",
];
