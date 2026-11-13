// The twelve viewpoints of the almanac. Each is a real place on the ground, looking at real ridges.
// heading: degrees clockwise from north. hfov: horizontal field of view (deg).
// hz: horizon row as fraction of frame height. vex: vertical exaggeration (illustration licence).
// snow: snowline (m) for the month (null = none). sun: [azimuth, elevation] used for lit/shade faces.
export const SCENES = [
  { m: 0, key: 'gener', place: 'Llívia', lng: 1.9662, lat: 42.4726, h: 45, heading: 128, hfov: 58, hz: 0.6, vex: 1.9, snow: 1050, sun: [205, 22] },
  { m: 1, key: 'febrer', place: 'Puigcerdà', lng: 1.9262, lat: 42.4395, h: 25, heading: 178, hfov: 54, hz: 0.62, vex: 2.0, snow: 1300, sun: [150, 25] },
  { m: 2, key: 'marc', place: 'Bolvir', lng: 1.8835, lat: 42.4268, h: 30, heading: 222, hfov: 56, hz: 0.6, vex: 2.2, snow: 1750, sun: [135, 35] },
  { m: 3, key: 'abril', place: 'All', lng: 1.828, lat: 42.383, h: 60, heading: 52, hfov: 52, hz: 0.55, vex: 2.5, snow: 2150, sun: [150, 50] },
  { m: 4, key: 'maig', place: 'Odelló', lng: 2.030, lat: 42.490, h: 60, heading: 225, hfov: 58, hz: 0.5, vex: 2.2, snow: 2450, sun: [140, 55] },
  { m: 5, key: 'juny', place: 'Guils de Cerdanya', lng: 1.8735, lat: 42.4545, h: 30, heading: 148, hfov: 64, hz: 0.6, vex: 2.0, snow: 2780, sun: [300, 6] },
  { m: 6, key: 'juliol', place: 'Meranges', lng: 1.7795, lat: 42.4705, h: 50, heading: 165, hfov: 60, hz: 0.45, vex: 1.8, snow: null, sun: [120, 55] },
  { m: 7, key: 'agost', place: 'Das', lng: 1.87, lat: 42.36, h: 90, heading: 300, hfov: 56, hz: 0.55, vex: 2.4, snow: null, sun: [200, 50] },
  { m: 8, key: 'setembre', place: 'Lles de Cerdanya', lng: 1.700, lat: 42.398, h: 200, heading: 122, hfov: 56, hz: 0.45, vex: 1.9, snow: null, sun: [200, 38] },
  { m: 9, key: 'octubre', place: 'Martinet', lng: 1.700, lat: 42.368, h: 70, heading: 96, hfov: 56, hz: 0.55, vex: 2.2, snow: 2650, sun: [190, 30] },
  { m: 10, key: 'novembre', place: 'Puigcerdà', lng: 1.9255, lat: 42.4255, h: 40, heading: 18, hfov: 64, hz: 0.6, vex: 2.0, snow: 2050, sun: [190, 22] },
  { m: 11, key: 'desembre', place: 'Bellver de Cerdanya', lng: 1.797, lat: 42.362, h: 60, heading: 296, hfov: 52, hz: 0.55, vex: 2.0, snow: 1150, sun: [120, 20] },
];

// Named summits (approximate; snapped to the DEM maximum nearby) with a line for the info card.
export const PEAKS = [
  { name: 'Puigmal', lng: 2.1167, lat: 42.3833, d: 'El gran cim arrodonit del Pirineu oriental, sobre Err i la vall de Núria.' },
  { name: 'Pic Carlit', lng: 1.930, lat: 42.570, d: 'El sostre de la Cerdanya, coronat de roca sobre els estanys de Lanós i les Bulloses.' },
  { name: 'Puigpedrós', lng: 1.742, lat: 42.484, d: 'Cim de granit al capdamunt de la vall de Meranges, amb els estanys de Malniu als peus.' },
  { name: "Tosa d'Alp", lng: 1.889, lat: 42.3225, d: 'Cim de les pistes de la Molina i Masella, balcó sobre tota la plana.' },
  { name: 'Vulturó', lng: 1.683, lat: 42.284, d: 'El punt més alt de la serra del Cadí, una muralla de roca que tanca la vall pel sud.' },
  { name: 'Canal Baridana', lng: 1.712, lat: 42.289, d: 'Puig de la Canal Baridana, un dels merlets de la paret nord del Cadí.' },
  { name: "Cambra d'Ase", lng: 2.172, lat: 42.481, d: 'Cim en forma de circ glacial sobre Eina i Sant Pere dels Forcats.' },
  { name: 'Finestrelles', lng: 2.149, lat: 42.403, d: 'Pic de Finestrelles, a la carena fronterera entre Err, Eina i Núria.' },
  { name: 'Tossa Plana de Lles', lng: 1.683, lat: 42.493, d: 'Llarga carena de pastures altes entre Lles, Arànser i Andorra.' },
  { name: 'Pic Peric', lng: 2.012, lat: 42.587, d: 'El Gran Peric, cim de granit sobre les Bulloses i el pla de Barrès.' },
];
