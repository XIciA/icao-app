import { Fragment } from 'react';
import { Pressable, StyleSheet, View, Linking } from 'react-native';
import { AppText } from '@/components/ui';
import { Volume2 } from '@/components/ui/icons';
import type { VocabularyWord } from '../types';
import { speakVocabularyWithFeedback } from '../speech';
import { originalExamplesFor } from '../original-examples';

function ExampleText({text,word}: {text:string; word:string}) {
  const term = word.trim().toLowerCase();
  const value = text.toLowerCase();
  let cursor = 0;
  const fragments = [];
  if (term) {
    let at = value.indexOf(term);
    while (at >= 0) {
      const after = at + term.length;
      if (!/[a-z]/.test(value[at-1] ?? '') && !/[a-z]/.test(value[after] ?? '')) {
        fragments.push(text.slice(cursor,at), <AppText key={at} style={styles.highlight}>{text.slice(at,after)}</AppText>);
        cursor = after;
      }
      at = value.indexOf(term,after);
    }
  }
  return <AppText style={styles.example}>{fragments}{text.slice(cursor)}</AppText>;
}

/** Render only source-backed examples. Older cached books can lack individual modules. */
export function VocabularyLearningDetails({ word, examplesOnly }: { word: VocabularyWord; examplesOnly?: boolean }) {
  const content = examplesOnly ? undefined : word.learningContent;
  const examples = originalExamplesFor(word);
  return <View style={styles.sections}>
    {examples.length > 0 && <View style={styles.section}>
      <AppText style={styles.title}>原文例句</AppText>
      {examples.map((example,index)=><View key={index} style={[styles.entry,index > 0 && styles.rule]}>
        <View style={styles.row}>
          <ExampleText word={word.word} text={example.text} />
          <Pressable accessibilityRole="button" accessibilityLabel="播放原文例句" hitSlop={8}
            onPress={() => void speakVocabularyWithFeedback(example.text)} style={styles.sound}>
            <Volume2 color="#007aff" size={15} />
          </Pressable>
        </View>
        <AppText style={styles.meaning}>{example.translation}</AppText>
        <AppText style={styles.source}>来源：{example.source.label}</AppText>
      </View>)}
    </View>}
    {content?.collocations.length ? <View style={styles.section}>
      <AppText style={styles.title}>词组搭配</AppText>
      {content.collocations.map((item,index) => <View key={item.wordId} style={[styles.entry,index > 0 && styles.rule]}>
        <View style={styles.row}><AppText style={styles.head}>{item.word}</AppText><AppText style={styles.source}>{item.source.label}</AppText></View>
        <AppText style={styles.meaning}>{item.meaning}</AppText>
      </View>)}
    </View> : null}
    {content?.derivatives.length ? <View style={styles.section}>
      <AppText style={styles.title}>派生词与同根词</AppText>
      {content.derivatives.map((item,index) => <View key={item.wordId} style={[styles.entry,index > 0 && styles.rule]}>
        <AppText style={styles.head}>{item.word}</AppText><AppText style={styles.meaning}>{item.meaning}</AppText>
      </View>)}
      <AppText style={[styles.source,styles.rule]}>派生关系：Princeton WordNet 3.0 · 释义：航空词库</AppText>
    </View> : null}
    {content?.roots.length ? <View style={styles.section}>
      <AppText style={styles.title}>词根构词</AppText>
      <View style={styles.formula}>{content.roots.map((item,index)=><Fragment key={index}>
        {index>0 && <AppText style={styles.title}>+</AppText>}
        <View style={styles.chip}><AppText style={styles.head}>{item.part}</AppText></View>
      </Fragment>)}</View>
      {content.roots.map((item,index)=><View key={index} style={[styles.row,index > 0 && styles.rule]}>
        <AppText style={styles.head}>{item.part}</AppText><AppText style={[styles.meaning,styles.grow]}>{item.meaning}</AppText>
        {item.source.url && <Pressable accessibilityRole="link" accessibilityLabel={'查看'+item.part+'构词来源'} hitSlop={6}
          onPress={() => void Linking.openURL(item.source.url!).catch(() => undefined)} style={styles.link}>
          <AppText style={styles.linkLabel}>{item.source.label}</AppText>
        </Pressable>}
      </View>)}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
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
  chip:{paddingHorizontal:11,minHeight:28,borderRadius:14,backgroundColor:'#fff',justifyContent:'center'},
  grow:{flex:1},
  link:{maxWidth:'36%',minHeight:30},
  linkLabel:{fontSize:12,lineHeight:17,fontWeight:'500',color:'#007aff'},
});
