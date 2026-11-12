// Cal·ligrama — the words the valley is made of.
// core: the words that make the texture (what you see from afar);
// rare: little phrases that appear here and there (what you find when you read).

export const LEX = {
  sky: {
    core: ['cel', 'blau', 'cel blau', 'cel blau', 'blau', 'cel', 'aire', 'cel net'],
    rare: ['una oreneta', 'l’àliga fa voltes', 'fa bo', 'vent del nord', 'blau de muntanya', 'aire fi', 'un estel de paper', 'migdia', 'tramuntana suau', 'un voltor badoca', 'llum'],
    rareP: 0.05,
  },
  cloud: {
    core: ['núvol', 'núvol', 'núvol', 'cotó', 'núvol', 'escuma'],
    rare: ['nuvolada', 'cúmul', 'castell de núvol', 'un núvol amb forma d’ovella', 'cotó fluix', 'nata'],
    rareP: 0.06,
  },
  meadow: {
    core: ['prat', 'herba', 'flors', 'fenc', 'prat', 'herba', 'prat', 'trèvol', 'herba', 'flors'],
    rare: ['dent de lleó', 'margarides', 'l’herba fa olor de sol', 'el vent pentina el prat', 'una abella', 'papallones', 'ranuncles', 'farigola', 'rosada', 'una llebre', 'camí de vaques', 'herba alta', 'la dalla dorm', 'violetes', 'un grill', 'fenc per a l’hivern', 'cirerer', 'un mur de pedra seca', 'esquelles lluny'],
    rareP: 0.08,
  },
  alpine: {
    core: ['gespa', 'pastura', 'gespa', 'herba curta', 'pastura', 'nabius', 'gespa'],
    rare: ['gencianes', 'una marmota xiula', 'ginebre', 'rododendre', 'aquí l’estiu dura poc', 'isards', 'orris', 'una cabana de pastor', 'flor de neu', 'nabius madurs', 'el ramat puja'],
    rareP: 0.08,
  },
  scrub: {
    core: ['bruc', 'ginebre', 'boix', 'bruc', 'matoll', 'nabiu', 'bruc'],
    rare: ['falgueres', 'gavarreres', 'un perdigot', 'romeguers', 'una serp que dorm', 'maduixetes'],
    rareP: 0.07,
  },
  rock: {
    core: ['roca', 'pedra', 'tartera', 'roca', 'cingle', 'pedra'],
    rare: ['isard', 'gralles', 'esquei', 'una fita', 'pedra freda', 'el corb', 'canal', 'llastres', 'pas dels isards'],
    rareP: 0.07,
  },
  snow: {
    core: ['neu', 'neu', 'neu', 'neu', 'glaç', 'neu'],
    rare: ['neu vella', 'congesta', 'blanc', 'neu de l’any passat', 'perdiu blanca'],
    rareP: 0.06,
  },
  water: {
    core: ['estany', 'aigua', 'aigua', 'estany', 'blau'],
    rare: ['truites', 'aigua freda', 'reflex del cel', 'una barca', 'granotes', 'un bany? brr'],
    rareP: 0.08,
  },
  // crops (class 16..22)
  crop: [
    { name: 'blat', core: ['BLAT', 'BLAT', 'BLAT', 'ESPIGA'], rare: ['blat madur', 'pa de pagès', 'roselles'], rareP: 0.05 },
    { name: 'ordi', core: ['ORDI', 'ORDI', 'ORDI'], rare: ['ordi daurat', 'garbes'], rareP: 0.05 },
    { name: 'userda', core: ['USERDA', 'USERDA', 'USERDA'], rare: ['flor lila', 'per a les vaques'], rareP: 0.05 },
    { name: 'patates', core: ['PATATES', 'TRUMFES', 'PATATES'], rare: ['trumfes de la Cerdanya', 'trinxat!'], rareP: 0.06 },
    { name: 'fenc', core: ['FENC', 'FENC', 'BALES', 'FENC'], rare: ['pallers', 'herba seca'], rareP: 0.05 },
    { name: 'prat de dall', core: ['DALL', 'PRAT', 'HERBA', 'PRAT'], rare: ['segat ahir', 'herba nova'], rareP: 0.05 },
    { name: 'llaurat', core: ['SOLC', 'TERRA', 'SOLC', 'LLAURAT'], rare: ['rostoll', 'terra negra'], rareP: 0.05 },
  ],
  stream: ['rierol', 'aigua clara', 'rierol', 'aigua', 'torrent'],
  segre: 'el Segre baixa cantant per la plana, ' +
    'neix a sota del Puigmal i passa per Llo, per Sallagosa i per Estavar, ' +
    'saluda Llívia i fa la volta a Puigcerdà, ' +
    'rega els prats de Bolvir, de Ger i d’Isòvol, ' +
    'passa pel pont de Bellver sense presses, ' +
    's’endú una mica de neu del Cadí i se’n va cap a Martinet i la Seu, ' +
    'cap a un mar que encara no ha vist mai · ',
};

// little drawings made of words
export const TREE = {
  fir: [['a'], ['vet', 'pi'], ['avet'], ['avet pi', 'avets'], ['avet avet']],
  pine: [['pi'], ['pinya'], ['pi negre'], ['pi pi pi']],
  leafy: [['fu', 'bed'], ['fulla', 'faig'], ['bedoll'], ['fulles']],
  rareRow: ['esquirol', 'bolets', 'rovelló', 'mussol'],
  trunk: 'tronc',
};

export const HOUSE = {
  roof: ['teula', 'teulada', 'teules', 'llosa'],
  church: 'campanar',
  bell: 'dring',
};

export const FLOCK = {
  sheep: ['bee', 'bee', 'ovella', 'bee', 'bèé', 'be'],
  cow: ['vaca', 'vaca', 'vedell', 'vaca'],
  bell: ['dring', 'dring', 'clinc'],
  dog: 'gos',
  shepherd: 'pastor',
};
