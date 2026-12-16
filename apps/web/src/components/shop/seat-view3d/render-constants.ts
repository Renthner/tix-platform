/** Look of the scene. Everything that decides how bright / contrasty the hall appears lives here. */
export const VIEW3D_RENDER = {
  /** Image based lighting from a neutral room (scene.environment): fills the interior softly. */
  environmentIntensity: 0.7,
  hemiIntensity: 0.7,
  hemiSky: 0xfff4e6,
  hemiGround: 0x8a7a68,
  sunIntensity: 0.9,
  fillIntensity: 0.35,
  exposure: 1.0,
  cameraNear: 0.1,
  /** Camera far plane: at least this many metres, else 6x the scene radius. */
  cameraFarMin: 120,
  /** Glow added to the own selection's chair (emissive intensity of its selection colour). */
  selectedEmissive: 0.2,
  /** Contact shadow below each chair: size relative to the chair footprint, and opacity. */
  shadowScale: 1.5,
  shadowOpacity: 0.45,
  /** Category / state marker dome: radius relative to the chair width; the selection is larger. */
  markerRadius: 0.055,
  markerSelectedFactor: 1.9,
  /** Ring on the floor around the own selection (relative to the larger footprint side). */
  ringScale: 1.7,
  /**
   * Point / spot lights kept from all models of a scene together (hall first, then the props, in
   * node order). Too many of them make the lit shaders fail to compile.
   */
  maxModelLights: 32,
  maxModelLightsWeak: 6,
} as const;
