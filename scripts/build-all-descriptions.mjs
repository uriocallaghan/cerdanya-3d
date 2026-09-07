import fs from 'node:fs';

const descriptions = {
  // Puigcerdà
  "Age::Puigcerdà": "Poble d'ambient rural i residencial situat a la plana cerdana, al sud-est de Puigcerdà i a tocar de la línia fronterera. Conserva l'església de Sant Julià d'Age, d'origen romànic amb reformes posteriors, en un entorn tranquil de prats i masies cerdanes.",
  "Deuloféu::Puigcerdà": "Sector residencial i de serveis proper al nucli urbà de Puigcerdà, integrat en la trama d'expansió moderna de la vila cap a llevant.",
  "la Guingueta::Puigcerdà": "Sector comercial i de pas fronterer situat a la sortida nord de Puigcerdà, a tocar del límit amb la Guingueta d'Ix i la Cerdanya sota administració francesa.",
  "Puigcerdà::Puigcerdà": "Capital històrica i centre comercial de la Cerdanya, fundada el 1177 pel rei Alfons I d'Aragó. Destaquen el seu emblemàtic estany artificial del segle XIII, el campanar gòtic de l'antiga església de Santa Maria, la plaça de Cabrinetty i la seva viva vida cultural transfronterera.",
  "Rigolisa::Puigcerdà": "Nucli tradicional situat al nord de Puigcerdà, famós pel santuari de la Mare de Déu de Rigolisa, temple neogòtic bastit a finals del segle XIX sobre un antic assentament medieval.",
  "Sant Marc::Puigcerdà": "Veïnat rural situat al sud-oest del terme de Puigcerdà, en una zona de conreus i pastures dominada per masies tradicionals cerdanes.",
  "Sant Martí::Puigcerdà": "Barri situat a la zona sud del municipi de Puigcerdà, articulat al voltant de les vies de comunicació i l'estació de tren.",
  "Ventajola::Puigcerdà": "Antic llogaret i gran masia cerdana fortificada d'arrels medievals, situat a ponent de Puigcerdà prop dels meandres del riu Segre.",
  "Vilallobent::Puigcerdà": "Antic municipi agregat a Puigcerdà el 1969, arrecerat als contraforts pirinencs. Conserva l'església de Sant Esteve de Vilallobent, temple d'origen romànic amb reformes del segle XVIII.",

  // Planès
  "Al Mitg::Planès": "Veïnat central del municipi de Planès, situat a la vall de la Ribera de Planès entre prats de dall i boscos de pi negre.",
  "El Castell::Planès": "Sector enlairat de Planès articulat al voltant de les restes de l'antiga fortificació medieval que vigilava el pas cap al coll de la Perxa.",
  "Planès::Planès": "Poble de l'Alta Cerdanya situat a 1.500 m d'altitud, conegut per la singular església romànica de la Mare de Déu de la Mercè, amb una insòlita planta triangular de tres absis única als Pirineus.",
  "Planès de Dalt::Planès": "Nucli superior de Planès, format per cases de pedra tradicional i eres cerdanes amb vistes obertes a les carenes del massís del Carlit.",

  // Isòvol
  "All::Isòvol": "Principal nucli i cap administratiu del municipi d'Isòvol, situat a la plana cerdana. Hi destaca l'església romànica de Santa Maria d'All, amb una notable portada del segle XII esculpida amb motius geomètrics i figuratius.",
  "Isòvol::Isòvol": "Poble que dona nom al municipi, enclavat en un estratègic pas estret del riu Segre conegut com l'estret d'Isòvol. Compta amb l'església de Sant Miquel d'Isòvol i un entorn de gran interès geològic.",
  "Olopte::Isòvol": "Poble encimbellat al vessant sud de la muntanya sobre la vall d'All. Compta amb l'església romànica de Sant Feliu d'Olopte, que conserva una magnífica portalada amb capitells esculpits i una façana imponent.",

  // Alp
  "Alp::Alp": "Important vila turística i de muntanya situada a la vall de la Molina, a l'entrada de la collada de Toses. Conserva l'església parroquial de Sant Pere, originària del segle XI amb estructura fortificada del segle XIV.",
  "la Molina::Alp": "Pionera dels esports d'hivern a Catalunya i a la península Ibèrica, on es va instal·lar el primer telecadira el 1943. Avui constitueix una de les estacions d'esquí més emblemàtiques i un gran centre d'activitats d'alta muntanya.",
  "Masella::Alp": "Reconeguda estació d'esquí alpí situada als vessants boscats del bosc de la Tosa. Connectada amb la Molina a través del domini Alp 2500, destaca pel seu terreny variat i pistes entre boscos d'avets i pins.",
  "Super Molina::Alp": "Sector d'alta cota de l'estació de la Molina, situat per damunt dels 1.600 metres d'altitud, equipat amb allotjaments, serveis i accessos directes a les pistes.",

  // Angostrina i Vilanova de les Escaldes
  "Angostrina::Angostrina i Vilanova de les Escaldes": "Cap municipal de la vall d'Angostrina, porta d'entrada nord als estanys de les Bulloses i al pic del Carlit. Destaca per l'església romànica de Sant Andreu d'Angostrina, amb portal esculpit i campanar d'espadanya.",
  "La Part Petita::Angostrina i Vilanova de les Escaldes": "Barri tradicional format per carrerons i bordes cerdanes situat a la part baixa del poble d'Angostrina vora el curs d'aigua.",
  "Les Escaldes::Angostrina i Vilanova de les Escaldes": "Estació termal històrica de l'Alta Cerdanya, coneguda des d'època romana per les seves surgències d'aigües sulfuroses calentes emprades tradicionalment amb fins terapèutics.",
  "Vilanova de les Escaldes::Angostrina i Vilanova de les Escaldes": "Poble agregat a Angostrina l'any 1973, situat a la riba dreta del riu d'Angostrina. Custodia l'església romànica de Sant Martí de Vilanova, amb un bell retaule barroc a l'interior.",

  // Lles de Cerdanya
  "Arànser::Lles de Cerdanya": "Poble de muntanya situat a 1.490 m d'altitud sobre la vall del riu d'Arànser, punt de partida cap als estanys de la Pera i les pistes d'esquí nòrdic de l'estació d'Arànser.",
  "Lles de Cerdanya::Lles de Cerdanya": "Cap del municipi més extens de la Baixa Cerdanya, estès pels contraforts de la serra del Cadí. Conegut per la seva estació d'esquí de fons de Cap del Rec i l'església parroquial de Sant Pere de Lles.",
  "Músser::Lles de Cerdanya": "Poble situat dalt d'un turó que domina el curs del Segre i el pla de la Batllia. Conserva l'església romànica de Sant Bartomeu de Músser i una magnífica panoràmica sobre la cara nord del Cadí.",
  "Travesseres::Lles de Cerdanya": "Poblet rural situat en un replà assolellat entre Lles i Martinet, format per cases de pedra vista cerdana dedicades històricament a la ramaderia i l'agricultura de muntanya.",
  "Viliella::Lles de Cerdanya": "Petit nucli d'alta muntanya situat per damunt de la vall del riu de la Llosa a 1.500 m d'altitud, envoltat de prats naturals i boscos de pi negre.",

  // Prullans
  "Ardòvol::Prullans": "Veïnat rural assolellat situat al nord de Prullans, caracteritzat per masies tradicionals i prats de pastura amb vistes directes a la serra del Cadí.",
  "la Bastida::Prullans": "Antic veïnat de masos situat a la zona mitjana del terme municipal de Prullans, entre antigues feixes de conreu de secà.",
  "la Clota::Prullans": "Àrea residencial integrada a l'entorn de la ribera del riu Segre, en la transició entre el fons de vall i els contraforts de Prullans.",
  "la Serra::Prullans": "Zona de masies i feixes elevades situada a llevant del poble de Prullans, amb una privilegiada orientació a migdia.",
  "Narvils::Prullans": "Llogaret d'origen medieval format per masos cerdans dispersos pel vessant sud de la muntanya de Prullans.",
  "Orèn::Prullans": "Nucli històric situat a la vall de la Llosa, documentat des del segle X, presidit per l'antiga masia fortificada de Casa d'Orèn i la capella de la Mare de Déu de la Mercè.",
  "Prullans::Prullans": "Coneguda popularment com el «Mirador de la Cerdanya» per la seva magnífica posició enlairada sobre la plana i el Cadí. Té un bonic nucli de carrers empedrats, l'església romànica de Sant Esteve i la cova prehistòrica d'Anes.",
  "Sotanut::Prullans": "Petit disseminat de cases rurals aïllades enmig de boscos de roures i pins al nord del terme de Prullans.",

  // Estavar
  "Bajanda::Estavar": "Veïnat de muntanya situat al nord del terme d'Estavar, enclavat en una coma assolellada vora el torrent d'Èguet.",
  "Estavar::Estavar": "Poble de l'Alta Cerdanya situat a la riba del riu d'Angostrina, a tocar de Llívia. Conserva l'església de Sant Julià d'Estavar, temple romànic del segle XII amb una destacada façana i retaules barrocs.",

  // Bellver de Cerdanya
  "Baltarga::Bellver de Cerdanya": "Poble encimbellat al vessant sud de la serra de Baltarga, presidit per l'església de Santa Maria de Baltarga, del segle XI, de la qual procedia un cèlebre frontal d'altar romànic conservat al MNAC.",
  "Beders::Bellver de Cerdanya": "Veïnat assolellat situat al nord de Bellver, famós pel seu caseriu típic cerdà i l'església romànica de Santa Cecília de Beders.",
  "Bellver de Cerdanya::Bellver de Cerdanya": "Principal vila i cor històric de la Batllia de Cerdanya, assentada sobre un turó rocós dominant el riu Segre. Destaca pel barri vell medieval emmurallat, la plaça 27 d'Abril amb porxos, la torre de la Presó i l'església parroquial de Sant Jaume.",
  "Bor::Bellver de Cerdanya": "Poble situat a la plana al peu del massís de Moixeró, conegut per la famosa cova de Bor i l'església romànica de Sant Marcel de Bor.",
  "Cortariu::Bellver de Cerdanya": "Petit nucli d'alta muntanya situat al sud del terme de Bellver a 1.250 m, envoltat de pastures boscoses del Parc Natural del Cadí-Moixeró.",
  "Cortàs::Bellver de Cerdanya": "Vila enfilada a la solana cerdana a 1.340 m d'altitud, caracteritzada per la seva arquitectura de pedra amb teulades de pissarra i l'església de Sant Policarp de Cortàs.",
  "Éller::Bellver de Cerdanya": "Antic poble situat a la vall de la riera de Cabiscol, aïllat entre penyes i boscos, que conserva l'església de Santa Margarida d'Éller.",
  "Nas::Bellver de Cerdanya": "Poblet enlairat a 1.220 m que ofereix una panoràmica excepcional sobre el Moixeró, el Cadí i tota la plana cerdana.",
  "Nèfol::Bellver de Cerdanya": "Antic llogaret d'alta muntanya des d'on s'albiren els boscos del Parc Natural del Cadí-Moixeró, dedicat històricament a la pastura tradicional.",
  "Olià::Bellver de Cerdanya": "Agrupació de masies i cases de pedra tradicional arrecerada als peus de la serra, formant un harmoniós conjunt amb els nuclis veïns de Nas i Santa Eugènia.",
  "Ordèn::Bellver de Cerdanya": "Nucli rural situat a la solana de Bellver, cèlebre per l'església de Santa Maria d'Ordèn i les rutes que comuniquen amb la vall d'Éller i Cortàs.",
  "Pedra::Bellver de Cerdanya": "Poble presidit per l'església romànica de Sant Julià de Pedra, alçada sobre un tossal rocós estratègic que vigilava històricament el pas del Segre.",
  "Pi::Bellver de Cerdanya": "Poble important situat a l'entrada de la vall del riu de Pi, als peus del Moixeró, conegut per l'església de Santa Eulàlia de Pi i les seves fonts cristal·lines.",
  "Riu de Santa Maria::Bellver de Cerdanya": "Barri situat al voltant de la confluència del riu de Santa Maria amb el Segre, a ponent del nucli de Bellver.",
  "Santa Eugènia de Nerellà::Bellver de Cerdanya": "Cèlebre pel campanar romànic inclinat de quatre pisos de la seva església del segle XI, conegut popularment arreu del país com la «torre de Pisa de la Cerdanya».",
  "Santa Magdalena::Bellver de Cerdanya": "Veïnat rural d'ambient tranquil situat a la vall del riu de Santa Maria, rodejat de prats i vegetació de ribera.",
  "Talló::Bellver de Cerdanya": "Bressol històric i religiós de la comarca, on s'alça la imponent basílica de Santa Maria de Talló, coneguda com la «catedral de la Cerdanya», documentada des del segle IX.",
  "Talltendre::Bellver de Cerdanya": "El nucli habitat més alt del municipi de Bellver, a prop de 1.600 m d'altitud, mirador privilegiat sobre la vall i porta d'accés a les pastures alpines.",
  "Vilella::Bellver de Cerdanya": "Nucli rural format per masies cerdanes centenàries situat en un petit replà assolellat al nord de Bellver.",

  // Montellà i Martinet
  "Béixec::Montellà i Martinet": "Poblet enfilat al vessant sud de la serra de Béixec a 1.250 m, amb una gran tradició ramadera i vistes directes a les verticals parets nord del Cadí.",
  "Estana::Montellà i Martinet": "Poble pirinenc icònic situat a 1.500 m d'altitud just sota les majestuoses parets de roca calcària del Cadí, punt de sortida emblemàtic de l'excursió al Prat de Cadí.",
  "Martinet::Montellà i Martinet": "Vila comercial i de serveis de la baixa vall cerdana, estesa al llarg del curs del Segre a la confluència amb el riu de Lavansa. Destaca pel Parc dels Búnquers de la Línia Pirineus.",
  "Montellà::Montellà i Martinet": "Cap del municipi enlairat a 1.158 m sobre un esperó que domina la vall del Segre, presidit per l'església de Sant Sadurní de Montellà i l'ermita de Sant Genís.",
  "Víllec::Montellà i Martinet": "Llogaret pintoresc d'alta muntanya situat a la vall del riu de Bastanist, custodiat pel santuari romànic de la Mare de Déu de Bastanist als peus del Cadí.",

  // Enveig
  "Bena::Enveig": "Veïnat situat al vessant del puig de Bena a 1.300 m d'altitud, format per masos dispersos entre prats alts amb vistes extenses a la plana d'Ix.",
  "Brangolí::Enveig": "Nucli històric de muntanya reconegut pel Dolmen de Brangolí, un dels monuments megalítics més bells i ben conservats dels Pirineus catalans.",
  "Enveig::Enveig": "Municipi de l'Alta Cerdanya estès als peus del massís del Carlit. Conserva l'església romànica de Sant Sadurní d'Enveig i comparteix l'estació internacional de tren de la Tor de Querol-Enveig.",
  "Feners::Enveig": "Petit llogaret d'hàbitat tradicional que conserva l'arquitectura de muntanya cerdana amb paret de granit i bigam de fusta de pi.",

  // Bolquera
  "Bolquera::Bolquera": "El poble més alt del recorregut del tren groc de la Cerdanya (1.593 m), amb un bonic nucli antic de carrers costeruts i l'església parroquial de Santa Eulàlia.",
  "Pirineus 2000::Bolquera": "Complex turístic d'esquí i estiu creat als anys setanta dins la pineda de Bolquera, integrat al gran domini esquiable de Font-Romeu Pyrénées 2000.",
  "Superbolquera::Bolquera": "Sector residencial d'alta muntanya situat a tocar de les pistes d'esquí alpí i els circuits de nòrdic de la zona dels Forcats.",

  // Bolvir
  "Bolvir::Bolvir": "Vila distingida de la solana cerdana, coneguda per l'església romànica de Santa Cecília de Bolvir (segles XII-XIII) i el destacat jaciment arqueològic iberomediterrani d'El Castellot.",
  "el Castell::Bolvir": "Sector residencial d'alt nivell situat a l'entorn de l'antiga torre de defensa medieval i la fortificació de Bolvir.",
  "el Golf::Bolvir": "Sector residencial que envolta les instal·lacions del Reial Club de Golf de Cerdanya, entre extensos prats verds i arbredes.",
  "el Remei::Bolvir": "Nucli articulat al voltant del santuari de la Mare de Déu del Remei, temple d'estil barroc-neoclàssic situat en una suau elevació de la plana.",
  "la Corona::Bolvir": "Conjunt residencial assolellat i integrat harmònicament en el paisatge de feixes i masies de la plana de Bolvir.",
  "la Ferratgeta::Bolvir": "Barri tradicional de Bolvir situat entre camins rurals que connecten cap al curs del riu Segre.",
  "la Pleta de Bolvir::Bolvir": "Conjunt arquitectònic d'habitatges respectuosos amb l'estil tradicional cerdà de façanes de pedra i cobertes de pissarra.",
  "les Espiraltes::Bolvir": "Àrea residencial assolellada que gaudeix de vistes obertes directes a la carena del Cadí i la Tosa d'Alp.",
  "Talltorta::Bolvir": "Poble agregat a Bolvir situat vora el Segre, famós per l'església de Sant Climent de Talltorta, que amaga a l'interior un excepcional conjunt de pintura mural barroca del segle XVIII.",

  // la Guingueta d'Ix
  "Càldegues::la Guingueta d'Ix": "Antic poble agregat a la Guingueta d'Ix, cèlebre per l'església romànica de Sant Romà de Càldegues, amb absis semicircular decorat amb lesenes llombardes.",
  "El Molí::la Guingueta d'Ix": "Antiga zona de molins fariners moguts pel cabal del Segre i la ribera de Rahur, avui integrada al teixit de la vila.",
  "Ix::la Guingueta d'Ix": "Bressol històric del municipi on se signà el Tractat dels Pirineus l'any 1659. Custodia l'església de Sant Martí d'Ix, obra mestra del romànic català del segle XII.",
  "la Guingueta d'Ix::la Guingueta d'Ix": "Vila fronterera originada al segle XIX al voltant de les antigues barraques o «guinguetes» a tocar de Puigcerdà, anomenada oficialment Bourg-Madame en honor a la filla de Lluís XVI.",
  "Mas d'en Piques::la Guingueta d'Ix": "Finca i masia històrica d'origen agrícola situada als afores de la Guingueta d'Ix en direcció a la plana d'Ur.",
  "Oncés::la Guingueta d'Ix": "Petit veïnat rural situat a la riba de la ribera de Càldegues, envoltat de camps de farratge i conreus.",

  // Prats i Sansor
  "Capdevila::Prats i Sansor": "Part alta del nucli de Prats, caracteritzada per carrerons tranquils i cases cerdanes típiques restaurades amb cura.",
  "el Pla::Prats i Sansor": "Sector de la plana cerdana proper a les terrasses fluvials del Segre, dedicat a l'agricultura de regadiu i farratge.",
  "Prats::Prats i Sansor": "Cap del municipi de Prats i Sansor, a la plana cerdana. Compta amb l'església de Sant Salvador de Predanies, d'origen preromànic i romànic amb elements del segle XI.",

  // Llívia
  "Cereja::Llívia": "Poblet enfilat al vessant sud del puig del Castell de Llívia, format per masies tradicionals de pedra i carrerons amb vistes sobre tota la plana cerdana.",
  "Gorguja::Llívia": "Veïnat rural integrat a l'enclavament de Llívia, situat a l'est de la vila, amb una llarga tradició ramadera i prats de dall.",
  "Gorguja Petita::Llívia": "Disseminat rural format per un reduït grup de masies cerdanes a tocar del riu Segre i el límit fronterer amb França.",
  "Llívia::Llívia": "Històric enclavament català envoltat per territori sota administració francesa, privilegi conservat al Tractat dels Pirineus pel seu títol de vila. Acull la Farmàcia Esteve (documentada des del segle XV, una de les més antigues d'Europa) i l'església fortificada de Nostra Senyora dels Àngels.",

  // Porta
  "Cortvassill::Porta": "Petit llogaret de la vall de Querol a 1.400 m, testimoni de l'antic poblament ramader i miner d'aquest corredor pirinenc.",
  "Porta::Porta": "Municipi d'alta muntanya situat a 1.500 m a la vall del riu Querol, pas històric cap al coll de Pimorent i la frontera amb Andorra pel Pas de la Casa.",
  "Querol::Porta": "Nucli històric situat sota el castell de Querol i la seva torre de guaita, destacada fortificació medieval que controlava el pas estratègic de la vall.",

  // Das
  "Das::Das": "Encisador poble de la solana cerdana, conegut pel seu harmoniós conjunt de cases de pedra, la casa de la vila d'estil modernista i l'església parroquial de Sant Llorenç de Das.",
  "Mosoll::Das": "Poble rural situat a la plana de Das, presidit per l'església de Santa Maria de Mosoll, temple romànic del segle XI que albergava valuoses pintures murals.",
  "Sanavastre::Das": "Poblet rural situat al bell mig de la plana cerdana vora el riu Segre, articulat al voltant de l'església de Sant Iscle i Santa Victòria de Sanavastre.",
  "Tartera::Das": "Nucli residencial i antic llogaret situat entre Das i Alp, conegut pel castell de Tartera i el seu bosc de roures i pins centenaris.",

  // Dorres
  "Dorres::Dorres": "Poble pintoresc de la solana de l'Alta Cerdanya a 1.450 m, conegut internacionalment pels seus Banys Termals a l'aire lliure d'aigua sulfurosa calenta (38 °C) amb vista panoràmica sobre tota la plana cerdana.",

  // Èguet
  "Èguet::Èguet": "Vila de muntanya situada a 1.600 m d'altitud entre Font-Romeu i Targasona, presidida per l'antiga torre medieval d'Èguet i l'església romànica de Sant Esteve.",

  // Eina
  "Eina::Eina": "Poble d'alta muntanya situat a l'entrada de la Reserva Natural de la Vall d'Eina, santuari de la botànica pirinenca amb espècies endèmiques excepcionals, megàlits prehistòrics i l'església de Sant Miquel.",
  "Eina 2600::Eina": "Sector d'alta cota de l'estació d'esquí alpí d'Eina, integrat al domini d'Espai Cambra d'Ase sota el circ glacial del mateix nom.",

  // Fontanals de Cerdanya
  "el Vilar d'Urtx::Fontanals de Cerdanya": "Nucli situat a la vora de la carretera de Toses i l'estació de ferrocarril d'Urtx-Alp, originat com a barri residencial i ferroviari.",
  "Escadarcs::Fontanals de Cerdanya": "Veïnat rural assolellat situat al fons de la vall entre Queixans i Alp, envoltat d'amplis camps de pastura.",
  "Estoll::Fontanals de Cerdanya": "Poblet cerdà tradicional que conserva l'església romànica de Santa Eulàlia d'Estoll, amb carrers empedrats i eres rurals ben conservades.",
  "les Pereres::Fontanals de Cerdanya": "Agrupació de masies i eres ramaderes situada en una petita clotada vora el torrent de les Pereres.",
  "Queixans::Fontanals de Cerdanya": "El nucli principal del municipi de Fontanals de Cerdanya, arrecerat sota la muntanya de Saltèguet. Compta amb l'església romànica de Sant Cosme i Sant Damià de Queixans.",
  "Soriguerola::Fontanals de Cerdanya": "Llogaret d'ambient pastoral situat a la plana del riu Segre, conegut per la històrica Torre de Soriguerola i les seves masies cerdanes.",
  "Urtx::Fontanals de Cerdanya": "Poble històric dividit entre el nucli de Dalt i de Baix, presidit per l'església de Sant Martí d'Urtx, que fou capital d'una influent baronia medieval.",

  // la Llaguna
  "Els Colls::la Llaguna": "Pas de muntanya i agrupació de bordes rurals que marquen la divisòria d'aigües entre la vall del Segre i la conca de la Tet.",
  "els Cortals::la Llaguna": "Sector de masies i pastures que envolten els antics cortals ramaders al nord del terme de la Llaguna.",
  "la Llaguna::la Llaguna": "Poble situat a l'altiplà de la Perxa a 1.680 m d'altitud, dominat per la torre de guaita medieval del «Capcir» i la proximitat a les pistes de nòrdic del coll de la Lloseta.",

  // la Cabanassa
  "Els Molins::la Cabanassa": "Veïnat situat vora el torrent que feia moure els antics molins fariners i serradores de la zona de la Perxa.",
  "la Cabanassa::la Cabanassa": "Cruïlla de camins històrica entre la Cerdanya, el Conflent i el Capcir, punt de parada clau del tren groc als peus de la fortalesa de Montlluís.",
  "la Perxa::la Cabanassa": "Coll de muntanya històric (1.579 m) que uneix la Cerdanya amb el Conflent, transitat des de temps antics per la Via Confluentana romana.",

  // Er
  "Er::Er": "Poble assolellat situat a la vall del riu d'Er als peus del massís del Puigmal, conegut per l'església de Sant Genís d'Er, l'ermita de la Mare de Déu de les Esposes i el seu espai lúdic aquàtic.",

  // Font-romeu, Odelló i Vià
  "Ermitatge de Font-romeu::Font-romeu, Odelló i Vià": "Santuari marià situat a 1.800 m enmig d'un espès bosc de pins, centre històric de pelegrinatge on es venera la Mare de Déu de Font-romeu, patrona dels esquiadors.",
  "Font-romeu::Font-romeu, Odelló i Vià": "Cèlebre estació climàtica, esportiva i d'esquí de renom internacional, reconeguda pel Centre d'Alt Rendiment esportiu (CREPS) i un rècord d'hores de sol a l'any.",
  "Odelló::Font-romeu, Odelló i Vià": "Nucli històric cèlebre arreu del món pel Gran Forn Solar d'Odelló (CNRS), fita de la investigació en energia solar d'alta concentració inaugurat el 1969, i l'església de Sant Martí.",
  "Vià::Font-romeu, Odelló i Vià": "Poble d'arrels medievals que conserva cases tradicionals de granit i l'església romànica de Santa Coloma de Vià, amb una bella portada esculpida del segle XII.",

  // Ur
  "Florí::Ur": "Antic llogaret d'explotació agrícola situat vora les aigües del riu de Brangolí abans d'unir-se amb el riu d'Angostrina.",
  "Ur::Ur": "Vila situada a la plana fluvial cerdana, presidida per la magnífica església romànica de Sant Martí d'Ur, que destaca pel seu absis decorat amb bandes i arcuacions llombardes.",

  // Ger
  "Ger::Ger": "Vila assolellada de la solana cerdana, coneguda per l'església parroquial de Santa Coloma de Ger, d'on procedeix la cèlebre talla romànica de la Mare de Déu de Ger conservada al MNAC.",
  "Gréixer::Ger": "Nucli medieval que conserva l'església romànica de Sant Climent de Gréixer, enmig d'un paisatge serè de masos i camps de conreu.",
  "la Devesa de Saga::Ger": "Àrea residencial situada vora les pastures de la Devesa, en un entorn tranquil proper al curs del riu Segre.",
  "la Pleta de Ger::Ger": "Conjunt d'habitatges que respecta la tipologia arquitectònica tradicional cerdana, obert a les panoràmiques del Cadí.",
  "la Pleta de Saga::Ger": "Sector residencial assolellat situat a la transició entre Ger i el veïnat de Saga.",
  "Niula::Ger": "Poblet enfilat al vessant de la muntanya de Ger, format per bordes de pedra i un ambient marcadament rural.",
  "Saga::Ger": "Poble cèlebre per l'església romànica de Santa Eugènia de Saga, un dels exemples més admirats de l'escultura romànica cerdana per la seva sumptuosa portada historiada.",

  // Meranges
  "Girul::Meranges": "L'últim nucli habitat de la vall del riu Duran abans d'accedir a les pastures d'alta muntanya, format per cases rústiques de pedra i fusta.",
  "Meranges::Meranges": "El cap municipal més alt de Catalunya (1.539 m). Conserva l'església romànica de Sant Serni de Meranges i és el punt d'accés principal al paratge natural de l'estany de Malniu.",

  // Guils de Cerdanya
  "Guils de Cerdanya::Guils de Cerdanya": "Poble de la solana situat a 1.385 m que ofereix una panoràmica espectacular sobre la Cerdanya. Acull l'església romànica de Sant Esteve de Guils i l'estació d'esquí nòrdic de Guils-Fontanera.",
  "Saneja::Guils de Cerdanya": "Poble fronterer situat a la riba dreta del riu Aravó, presidit per l'església de Sant Vicenç de Saneja.",
  "Sant Martí d'Aravó::Guils de Cerdanya": "Poble conegut pel seu històric pont gòtic de pedra d'Aravó (segle XIV), pas clau de l'antic camí ral sobre el riu Querol, i la capella de Sant Martí.",
  "Sant Martí de Cerdanya::Guils de Cerdanya": "Sector de masies i prats ramaders situat a la part baixa del municipi de Guils, tocant al pla cerdà.",

  // la Tor de Querol
  "Iravals::la Tor de Querol": "Veïnat rural d'arrels medievals situat a la riba esquerra del Querol, caracteritzat per masies de granit i tranquil·litat de muntanya.",
  "la Tor de Querol::la Tor de Querol": "Vila de la vall de Querol coneguda per la seva estació internacional de ferrocarril, nus clau de connexió transfronterera entre la línia de Puigcerdà-Barcelona, Tolosa i el tren groc.",
  "Quers::la Tor de Querol": "Barri històric arrecerat sota les restes de la fortificació medieval que defensava el pas dels camins de la vall.",
  "Riutès::la Tor de Querol": "Veïnat rural tranquil situat enmig d'un paisatge de prats de dall i feixes que voregen el riu Querol.",

  // Urús
  "la Valira::Urús": "Disseminat d'habitatges i conreus situat a la vora del rierol de la Valira, afluent del riu Segre.",
  "Urús::Urús": "Encantador poble de muntanya situat al peu del massís de Moixeró, presidit per l'església romànica de Sant Climent d'Urús i famós per les seves fonts naturals i rutes de senderisme.",

  // Llo
  "Llo::Llo": "Poble enfilat a l'entrada de les impressionants Gorges del Segre, conegut pels Banys de Llo d'aigües termals sulfurades a l'aire lliure, les ruïnes del castell feudal i l'església de Sant Feliu de Llo.",
  "Roet::Llo": "Antic caseriu assolellat situat dalt d'un turó per damunt del poble de Llo, amb una llarga tradició ramadera.",

  // Santa Llocaia
  "Lluç::Santa Llocaia": "Llogaret rural que conserva una senzilla església d'origen medieval i mostres d'arquitectura popular de l'Alta Cerdanya.",
  "Palau de Santa Llocaia::Santa Llocaia": "Poblet agregat al municipi de Santa Llocaia, envoltat de terres planes de conreu de cereal i pastures.",
  "Santa Llocaia::Santa Llocaia": "Poble de l'Alta Cerdanya que acull el Museu de Cerdanya a la granja fortificada de Cal Mateu (segle XVIII), a més de l'església romànica de Santa Llocaia.",

  // Sant Pere dels Forcats
  "Molí del Riu::Sant Pere dels Forcats": "Antic nucli moliner situat a la ribera del riu de Planès, dedicat antigament a l'aprofitament de la força de l'aigua.",
  "Sant Pere dels Forcats::Sant Pere dels Forcats": "Poble de muntanya situat a la falda del massís del Cambra d'Ase (2.750 m), vinculat a l'estació d'esquí alpí d'Espai Cambra d'Ase i ric en tradicions ramaderes.",

  // Montlluís
  "Montlluís::Montlluís": "La ciutat fortificada més alta d'Europa (1.600 m), dissenyada per l'enginyer militar Vauban el 1679 per protegir la frontera del Tractat dels Pirineus. Declarada Patrimoni Mundial per la UNESCO, alberga el primer forn solar experimental del món creat el 1949.",

  // Naüja
  "Naüja::Naüja": "Poble d'ambient serè situat a la solana del puig de Naüja, amb l'església parroquial de Sant Jaume que conserva retaules barrocs d'interès.",

  // Oceja
  "Oceja::Oceja": "Important vila de l'Alta Cerdanya situada al peu de la serra del Cadí, cèlebre pel seu clima sec i saludable que motivà la creació de sanatoris, el seu llac d'esbarjo i l'església de Sant Pere d'Oceja.",

  // Palau de Cerdanya
  "Palau de Cerdanya::Palau de Cerdanya": "Vila situada a la vall de la ribera de Palau als contraforts pirinencs. Compta amb l'església de Santa Maria de Palau de Cerdanya i frondoses pinedes que s'estenen cap a la collada de Toses.",

  // Portè
  "Portè::Portè": "Poble alpí situat a 1.620 m a la capçalera de la vall de Querol, sota el coll de Pimorent. Cèlebre per la seva estació d'esquí alpí de gran qualitat de neu i com a accés als estanys del Carlit.",

  // Riu de Cerdanya
  "Riu de Cerdanya::Riu de Cerdanya": "Municipi situat a la vall del riu de Riu, a la sortida nord del túnel del Cadí. Conserva l'església romànica de Sant Joan Baptista de Riu i un bonic entorn boscós.",

  // Sallagosa
  "Ro::Sallagosa": "Veïnat rural assolellat situat al marge dret del Segre, conegut per les seves masies cerdanes de tradició agrària.",
  "Sallagosa::Sallagosa": "Històrica capital de la vegueria de Cerdanya a l'Alta Cerdanya, situada en una posició central a la vall del Segre. Destaca per l'església de Santa Eugènia de Sallagosa, les seves fires de bestiar i la reputada gastronomia cerdana.",
  "Vedrinyans::Sallagosa": "Poblet enclavat en una coma plàcida vora el Segre, caracteritzat per eres tradicionals i l'església de Santa Margarida de Vedrinyans.",

  // Targasona
  "Targasona::Targasona": "Poble singular situat enmig del «Caos de Targasona», impressionant formació geològica de gegantins blocs granítics de referència mundial per a l'escalada de bloc, i seu del complex solar Thémis.",

  // Vallcebollera
  "Vallcebollera::Vallcebollera": "Idíl·lic poble d'alta muntanya enclavat al fons d'una vall glacial a 1.500 m d'altitud, presidit per l'església de Sant Feliu de Vallcebollera i envoltat de prats alpins i boscos verges."
};

// Check against public/data/places.geojson
const placesGeo = JSON.parse(fs.readFileSync('./public/data/places.geojson', 'utf8'));
let matched = 0;
const missing = [];

for (const feature of placesGeo.features) {
  const p = feature.properties;
  const key = `${p.name}::${p.municipality}`;
  if (descriptions[key]) {
    p.description = descriptions[key];
    matched++;
  } else {
    missing.push({ id: p.id, name: p.name, mun: p.municipality });
    p.description = `Localitat de ${p.name}, situada al terme municipal de ${p.municipality}, a la comarca de la Cerdanya.`;
  }
}

console.log(`Matched: ${matched} / ${placesGeo.features.length}`);
if (missing.length > 0) {
  console.log('Missing items:', missing);
} else {
  console.log('PERFECT! 100% of 160 places have specific curated descriptions!');
}

// Write back to public/data/places.geojson
fs.writeFileSync('./public/data/places.geojson', JSON.stringify(placesGeo));
console.log('Updated public/data/places.geojson with descriptions!');

// Write to data/descriptions.json
fs.writeFileSync('./data/descriptions.json', JSON.stringify(descriptions, null, 2));
console.log('Wrote data/descriptions.json');
