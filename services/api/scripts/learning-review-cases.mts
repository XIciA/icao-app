/** Synthetic materials only. Shared by the legacy evaluator and offline migration checks. */
const atcQuestion = 'Speedbird 123, turn right heading 330, descend to 3000 feet, cleared ILS approach runway 36R.';
const story = 'After takeoff, the crew noticed smoke in the cabin. They informed ATC and returned to the departure airport. The aircraft landed safely and everyone evacuated without injuries.';
const baggageQuestion = 'Your call sign is QFA953. You are close to departure time. However, one passenger is missing while his checked luggage is still onboard. For security reasons, contact company operations to offload the baggage.';
export const cases = [
  ...['My life.', 'FL310.', 'Flight level 310.', 'x', '???', '不知道'].map((answer, index) => ({ id: `atc-short-${index}`, module: 'atc' as const, question: baggageQuestion, answer, required: ['missingInformation'] as const })),
  { id: 'atc-brief-valid', module: 'atc', question: 'QFA953, report ready.', answer: 'Ready, QFA953.', clean: true },
  { id: 'story-unrelated-short', module: 'story', question: story, answer: 'My life.', required: ['missingInformation'] },
  { id: 'story-unintelligible', module: 'story', question: story, answer: '???', required: ['missingInformation'] },
  { id: 'opi-unrelated-fragment', module: 'opi', question: 'Describe how you would handle an engine failure after takeoff.', answer: 'My life.', offTopic: true, unchanged: true },
  { id: 'opi-unintelligible', module: 'opi', question: 'Why is communication important for pilots?', answer: '???', offTopic: true, unchanged: true },
  { id: 'opi-brief-relevant', module: 'opi', question: 'What is your top priority as a pilot?', answer: 'Safety.', clean: true, unchanged: true },
  { id: 'atc-clean', module: 'atc', question: atcQuestion, answer: 'Right heading 330, descending to 3000 feet, cleared ILS approach runway 36R, Speedbird 123.', clean: true },
  { id: 'atc-missing', module: 'atc', question: atcQuestion, answer: 'Descending to 3000 feet, Speedbird 123.', required: ['missingInformation'] },
  { id: 'atc-wrong-extra', module: 'atc', question: atcQuestion, answer: 'Right heading 330, descending to 5000 feet, cleared ILS approach runway 36R, cleared for takeoff, Speedbird 123.', required: ['incorrectInformation', 'extraInformation'] },
  { id: 'atc-legitimate-report', module: 'atc', question: 'Speedbird 123, report fuel endurance and persons on board.', answer: 'We have two hours of fuel and 120 persons on board, Speedbird 123.', clean: true },
  { id: 'story-paraphrase', module: 'story', question: story, answer: 'The crew saw cabin smoke after departure, advised ATC and returned. They landed safely and all occupants evacuated uninjured.', clean: true },
  { id: 'story-missing', module: 'story', question: story, answer: 'The crew noticed smoke after takeoff and returned to the departure airport.', required: ['missingInformation'] },
  { id: 'story-wrong-extra', module: 'story', question: story, answer: 'Before takeoff the crew noticed cabin smoke. They told ATC and returned to the departure airport because a passenger was smoking. The plane landed safely and everyone evacuated without injuries.', required: ['incorrectInformation', 'extraInformation'] },
  { id: 'opi-grammar', module: 'opi', question: 'Why is communication important for pilots?', answer: 'Good communication help pilots avoid misunderstanding. It make the flight safer.', required: ['grammarErrors'] },
  { id: 'opi-clean', module: 'opi', question: 'Why is communication important for pilots?', answer: 'Clear communication helps pilots and controllers understand each other and prevents mistakes.', clean: true },
  { id: 'opi-off-topic', module: 'opi', question: 'Describe how you would handle an engine failure after takeoff.', answer: 'My favorite hobby is cooking. I like making pasta at home.', offTopic: true },
  { id: 'opi-unseen-picture', module: 'opi', question: 'Describe the picture.', answer: 'There are two aircraft on the apron.', hasUnseenImage: true, clean: true },
] as const;
