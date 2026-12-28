/**
 * What each layer of the globe shows, in one plain sentence.
 * @module ui/layerMeanings
 */
export const LAYER_MEANINGS = Object.freeze({
  satellites: 'Where each satellite is right now',
  flights: 'Aircraft in the air right now',
  military: 'Military aircraft that report their position',
  'local-adsb': 'Aircraft heard by your own radio receiver',
  'ais-live-vessels': 'Ships at sea right now',
  traffic: 'How busy the roads are',
  transit: 'Buses, trams and trains on their way',
  bikeshare: 'Rental bikes and free docks',
  cctv: 'Public street cameras',
  'recent-imagery': 'New satellite photos of an area you draw',
  'street-level': 'Photos taken from the street',
  'alpr-cameras': 'Cameras that read number plates',
  'military-installations': 'Known military sites',
  'local-datacenters': 'Buildings that run the internet',
  'telegeography-submarine-cables': 'Internet cables under the sea',
  'local-dams': 'Dams and reservoirs',
  'rocket-launches': 'Rocket launches, past and planned',
  earthquakes: 'Where the ground shook, larger means stronger',
  'local-firms': 'Fires that satellites see from space',
  'fire-perimeters': 'Outlines of large wildfires',
  wind: 'Where the wind blows, and how fast',
  'weather-radar': 'Where it rains in the USA',
  'weather-satellite': 'Clouds seen from space, 2 to 3 hours old',
  'weather-lightning': 'Lightning over the Americas and the Pacific',
  'weather-cyclones': 'Storms of the Atlantic and the east Pacific',
  directions: 'The way from one place to another',
  radio: 'Radio stations around the world',
});
