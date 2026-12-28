import type { SelectedWord } from '@/features/question-bank/static-word-lookup/context';
import { Fragment } from 'react';
import { vocabularyTerms } from '@icao/contracts/vocabulary-live';
import { Pressable, StyleSheet, View, Linking, Text } from 'react-native';
import { AppText } from '@/components/ui';
import { Volume2 } from '@/components/ui/icons';
import type { VocabularyWord } from '../types';
import { speakVocabularyWithFeedback } from '../speech';
import { originalExamplesFor } from '../original-examples';

// Use complete forms, never a prefix or a fuzzy stem. The build-time
// frequency rules include sense-dependent synonyms that are not inflections.
const specialForms = new Map<string, string[]>([
  ['blow', ['blows', 'blew', 'blown', 'blowing']],
  ['criterion', ['criteria']],
  ['lose', ['loses', 'lost', 'losing']],
  ['malfunction', ['malfunctions', 'malfunctioned', 'malfunctioning']],
  ['misunderstand', ['misunderstood', 'misunderstanding']],
  ['overrun', ['overran', 'overruns', 'overrunning']],
  ['rise', ['rises', 'rose', 'risen', 'rising']],
  ['run', ['runs', 'ran', 'running']],
  ['VREF', ['Vref']],
]);
const literalOnly = new Set(['bank', 'bus', 'course', 'electric', 'fix', 'hold', 'ice', 'lift', 'port', 'stand', 'wake']);
const doubledFinal = new Set(['clog', 'control', 'defer', 'dim', 'emit', 'jam', 'skid', 'slam', 'stop', 'strap', 'transmit', 'trim']);

function exampleForms(term: string) {
  const special = specialForms.get(term);
  if (special) return [term, ...special];
  if (/^[A-Z]{2,}$/.test(term)) return [term, term + 's'];
  if (!/^[a-z][a-z -]*[a-z]$/.test(term) || term.length < 3 || literalOnly.has(term)) return [term];
  const plural = /[^aeiou]y$/.test(term) ? term.slice(0, -1) + 'ies'
    : /(?:ch|sh|s|x|z)$/.test(term) ? term + 'es' : term + 's';
  // Avoid conjugating a whole expression or treating an existing suffix as a stem.
  if (/[ -]|(?:ed|ing|ous|ness|tion|ment|ity)$/.test(term)) return [term, plural];
  const stem = doubledFinal.has(term) ? term + term.slice(-1) : term;
  const past = /[^aeiou]y$/.test(term) ? stem.slice(0, -1) + 'ied' : stem + (term.endsWith('e') ? 'd' : 'ed');
  const continuous = stem.replace(/([^e])e$/, '$1') + 'ing';
  return [term, plural, past, continuous];
}

type ExampleActions = { onLookup?: (selection: SelectedWord) => void; onPlay?: (text: string) => void };

function ExampleText({text,word,translation,onLookup}: {text:string; translation?: string; word:VocabularyWord} & ExampleActions) {
  const interactiveText = (start: number, end = text.length) => {
    const part = text.slice(start, end);
    if (!onLookup) return part;
    const nodes = [];
    let cursor = 0;
    for (const found of part.matchAll(/[a-zA-Z0-9]+(?:[’'‐‑-][a-zA-Z0-9]+)*/g)) {
      const offset = start + found.index;
      nodes.push(part.slice(cursor, found.index), <Text key={'term' + offset} accessibilityRole="button"
        accessibilityLabel={'查词：' + found[0]}
        onPress={() => onLookup({ word: found[0], sentence: text, translation, offset })}>{found[0]}</Text>);
      cursor = found.index + found[0].length;
    }
    return [...nodes, part.slice(cursor)];
  };
  const terms = vocabularyTerms(word);
  if (!terms.length) return <AppText style={styles.example}>{text}</AppText>;
  const forms = terms.flatMap(exampleForms).sort((a,b) => b.length - a.length);
  // Match the question-bank word boundaries, including digits and hyphens.
  // Work on the original string to preserve offsets, punctuation and speech.
  const alternatives = forms.map(form => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ -]+/g, '[ \\u2010\\u2011-]+'));
  const pattern = new RegExp('(?:' + alternatives.join('|') + ')', terms.some(t => /^[A-Z][A-Z0-9-]+$/.test(t)) ? 'g' : 'gi');
  const boundary = /[A-Za-z0-9_\u2010\u2011-]/;
  let cursor = 0;
  const fragments = [];
  for (const hit of text.matchAll(pattern)) {
    const at = hit.index, after = at + hit[0].length;
    if (boundary.test(text[at - 1] ?? '') || boundary.test(text[after] ?? '')) continue;
    fragments.push(interactiveText(cursor, at), <AppText key={at} testID="vocabulary-example-highlight" style={styles.highlight}>{interactiveText(at, after)}</AppText>);
    cursor = after;
  }
  return <AppText style={styles.example}>{fragments}{interactiveText(cursor)}</AppText>;
}

/** Render only source-backed examples. Older cached books can lack individual modules. */
export function VocabularyLearningDetails({ word, examplesOnly, excludeExample, onLookup, onPlay }: { word: VocabularyWord; examplesOnly?: boolean; excludeExample?: string } & ExampleActions) {
  const content = examplesOnly ? undefined : word.learningContent;
  const examples = originalExamplesFor(word).filter(item => item.text.trim() !== excludeExample);
  if (!examples.length && !content?.roots.length && !content?.collocations.length && !content?.derivatives.length) return null;
  return <View style={styles.sections}>
    {examples.length > 0 && <View style={styles.section}>
      <View style={styles.row}>
        <AppText style={styles.title}>原文例句</AppText>
        <AppText style={styles.title}>{examples.length} 条</AppText>
      </View>
      {examples.map((example,index)=><View key={index} style={[styles.entry,index > 0 && styles.rule]}>
        <View style={styles.row}>
          <ExampleText word={word} text={example.text} translation={example.translation} onLookup={onLookup} />
          <Pressable accessibilityRole="button" accessibilityLabel="播放原文例句" hitSlop={8}
            onPress={() => onPlay ? onPlay(example.text) : void speakVocabularyWithFeedback(example.text)} style={styles.sound}>
            <Volume2 color="#007aff" size={15} />
          </Pressable>
        </View>
        <AppText style={styles.meaning}>{example.translation}</AppText>
        <AppText style={styles.source}>来源：{example.source.label}</AppText>
      </View>)}
    </View>}
    {content?.collocations.length ? <View style={styles.section}>
      <AppText style={styles.title}>词组搭配</AppText>
      {content.collocations.map((item,index) => <View key={item.wordId+":"+index} style={[styles.entry,index > 0 && styles.rule]}>
        <View style={styles.row}><AppText style={styles.head}>{item.word}</AppText><AppText style={styles.source}>{item.source.label}</AppText></View>
        <AppText style={styles.meaning}>{item.meaning}</AppText>
      </View>)}
    </View> : null}
    {content?.derivatives.length ? <View style={styles.section}>
      <AppText style={styles.title}>派生与同根词</AppText>
      {content.derivatives.map((item,index) => <View key={item.wordId+":"+index} style={[styles.entry,index > 0 && styles.rule]}>
        <AppText style={styles.head}>{item.word}{item.partOfSpeech ? <AppText style={styles.pos}> {item.partOfSpeech}</AppText> : null}</AppText>
        <AppText style={styles.meaning}>{item.meaning}</AppText>
      </View>)}
    </View> : null}
    {content?.roots.length ? <View style={styles.section}>
      <AppText style={styles.title}>词根构词</AppText>
      <View style={styles.formula}>{content.roots.map((item,index)=><Fragment key={index}>
        {index>0 && <AppText style={styles.title}>+</AppText>}
        <View style={styles.chip}><AppText style={styles.head}>{item.part}</AppText></View>
      </Fragment>)}</View>
      {content.roots.map((item,index)=><View key={index} style={[styles.row,index > 0 && styles.rule]}>
        <AppText style={styles.head}>{item.part}</AppText><AppText style={[styles.meaning,styles.grow]}>{item.meaning}</AppText>
        {!item.source.url && <AppText style={styles.source}>{item.source.label}</AppText>}
        {item.source.url && <Pressable accessibilityRole="link" accessibilityLabel={'查看'+item.part+'构词来源'} hitSlop={6}
          onPress={() => void Linking.openURL(item.source.url!).catch(() => undefined)} style={styles.link}>
          <AppText style={styles.linkLabel}>{item.source.label}</AppText>
        </Pressable>}
      </View>)}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  pos:{fontSize:13,fontWeight:'600',color:'#007aff'},
  sections:{alignSelf:'stretch',gap:12},
  section:{gap:10,borderRadius:18,backgroundColor:'#f5f5f7',paddingHorizontal:16,paddingVertical:14},
  title:{fontSize:12.5,fontWeight:'600',color:'#8e8e93',lineHeight:17},
  row:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',gap:10},
  entry:{gap:5},
  rule:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'rgba(60,60,67,.10)',paddingTop:11},
  example:{fontSize:15,lineHeight:23,flex:1},
  highlight:{fontSize:15,lineHeight:23,fontWeight:'600',backgroundColor:'rgba(0,122,255,.10)',color:'#0066d6'},
  meaning:{fontSize:13.5,lineHeight:20,color:'#6e6e73'},
  source:{fontSize:11.5,lineHeight:15,color:'#8e8e93',flexShrink:1},
  head:{fontSize:15,lineHeight:21,fontWeight:'600',letterSpacing:-.18,flexShrink:1},
  sound:{alignItems:'center',justifyContent:'center',width:28,height:28,borderRadius:14,backgroundColor:'#fff'},
  formula:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:6},
  chip:{maxWidth:'100%',paddingHorizontal:11,minHeight:28,borderRadius:14,backgroundColor:'#fff',justifyContent:'center'},
  grow:{flex:1},
  link:{maxWidth:'36%',minHeight:30},
  linkLabel:{fontSize:12,lineHeight:17,fontWeight:'500',color:'#007aff'},
});
