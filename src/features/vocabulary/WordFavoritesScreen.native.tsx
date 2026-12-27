import { useWordLookupUpdates } from '@/features/question-bank/static-word-lookup/use-word-lookup';
import { useAuth } from '@/features/auth/AuthProvider';
import { captureLearningWriteContext } from '@/features/sync/learning-sync.native';
import { useSaveAction } from './use-save-action.native';
import { RefreshCw, Star } from '@/components/ui/icons';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TopBar } from '@/components/navigation/TopBar';
import { CenteredState } from '@/components/states/CenteredState';
import { AppText, Button, Screen } from '@/components/ui';
import { getStaticWordLookupEntries } from '@/features/question-bank/static-word-lookup/repository';
import { colors, spacing } from '@/theme';
import { buildWordFavoriteItems, type WordFavoriteItem } from './favorites';
import { migrateLegacyVocabularyFavorites, useWordFavorites } from './progress-store.native';
import { useVocabularyCatalog } from './use-vocabulary-catalog';
import { WordCollectionRow } from './components/WordCollectionRow.native';
import { VocabularyLearningDetails } from './components/VocabularyLearningDetails';
import { collectionStyles } from '@/components/learning/CollectionList.native';
import { EmptyState, InlineLoadingState } from '@/components/states/EmptyState';

export function WordFavoritesScreen() {
  const lookupRevision = useWordLookupUpdates();
  const favorites = useWordFavorites();
  const auth = useAuth();
  const insets = useSafeAreaInsets();
  const [expanded, setExpanded] = useState<string>();
  const [removed, setRemoved] = useState<{ item: WordFavoriteItem; context: ReturnType<typeof captureLearningWriteContext> }>();
  useEffect(() => { setRemoved(undefined); setExpanded(undefined); }, [auth.account?.accountId]);
  const save = useSaveAction();
  const { loadResult, loadError, retry } = useVocabularyCatalog();
  const books = useMemo(() => loadResult?.dataset.books ?? [], [loadResult]);
  const wordsById = useMemo(() => new Map(books.flatMap(book => book.words.map(word => [word.id, word] as const))), [books]);

  useEffect(() => {
    if (favorites.ready && books.length) void migrateLegacyVocabularyFavorites(books).catch(() => undefined);
  }, [books, favorites.ready, favorites.state.updatedAt]);

  const items = useMemo(() => buildWordFavoriteItems({
    books,
    lookupEntries: getStaticWordLookupEntries(),
    state: favorites.state,
  // The lookup repository is an external snapshot; its revision invalidates this projection.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [books, favorites.state, lookupRevision]);

  const loadingVocabulary = !loadResult && !loadError;

  const resourceAction = favorites.ready && !favorites.error && items.length && (loadError || loadingVocabulary) ? <Pressable
    accessibilityRole="button" accessibilityLabel={loadError ? '词书资源暂时不可用，重试加载；查词收藏仍可查看' : '正在补充词书收藏内容'}
    disabled={!loadError} onPress={retry} style={styles.resourceAction}>
    <RefreshCw size={16} color={loadError ? colors.accent : colors.mutedForeground} />
    <AppText variant="micro" color={loadError ? colors.accent : colors.mutedForeground}>{loadError ? '词书重试' : '加载词书'}</AppText>
  </Pressable> : undefined;

  return save.wrap(
    <Screen canvas={colors.grouped} contentStyle={styles.screen} header={<TopBar title="单词收藏" right={resourceAction} actionWidth={resourceAction ? 92 : undefined} />}>
      {favorites.error ? (
        <CenteredState allowReturn={false} kind="failure" actionLabel="重试" onAction={favorites.retry} />
      ) : !favorites.ready ? (
        <InlineLoadingState label="正在加载单词收藏…" />
      ) : items.length || loadError ? (
        <FlatList
          style={styles.listContent}
          contentContainerStyle={items.length ? collectionStyles.surface : styles.emptyList}
          extraData={expanded}
          data={items}
          keyExtractor={(item) => item.key}
          ListEmptyComponent={(
            <EmptyState icon={Star} tone="amber" title="暂时没有可显示的收藏"
              description="词书资源恢复后会自动补齐其中的收藏。" actionLabel="重试加载词书" onAction={retry} />
          )}
          renderItem={({ item, index }) => (
            <WordCollectionRow word={item.word} ipa={item.ipa} meaning={item.aviationMeaning || item.meaning} favorite saving={save.saving}
              last={index === items.length - 1} expanded={expanded === item.key}
              onToggleDetails={() => setExpanded(current => current === item.key ? undefined : item.key)}
              onFavoriteChange={value => { const context = captureLearningWriteContext(); void save.run(() => favorites.setFavorite({ word: item.word, wordId: item.wordIds[0] }, value), () => setRemoved({ item, context }), context); }}
              details={item.generalMeaning || item.example || item.exampleTranslation || item.bookNames.length || item.aviationMeaning && item.meaning !== item.aviationMeaning ? <>
                {item.aviationMeaning && item.meaning !== item.aviationMeaning ? <AppText variant="caption">词书释义：{item.meaning}</AppText> : null}
                {item.generalMeaning ? <AppText variant="caption">常用释义：{item.generalMeaning}</AppText> : null}
                {wordsById.get(item.wordIds[0])?.learningContent ? <VocabularyLearningDetails word={wordsById.get(item.wordIds[0])!} /> : <>
                  {item.example ? <AppText variant="caption">{item.example}</AppText> : null}
                  {item.exampleTranslation ? <AppText variant="caption">{item.exampleTranslation}</AppText> : null}
                </>}
                {item.bookNames.length ? <AppText variant="micro">词书：{item.bookNames.join('、')}</AppText> : null}
              </> : undefined}>
              <AppText variant="micro" color={colors.mutedForeground}>收录于：{item.sources.map(source => source === 'lookup' ? '查词词典' : '学习词书').join('、')}</AppText>
            </WordCollectionRow>
          )}
          showsVerticalScrollIndicator={false}
        />
      ) : loadingVocabulary ? (
        <InlineLoadingState label="正在加载单词收藏…" />
      ) : (
        <EmptyState icon={Star} tone="amber" title="暂无单词收藏" description="在题库、单词学习、陆空通话精听或航空英语精读中点星标，收藏的单词都会出现在这里。" />
      )}
      {removed ? <View style={[styles.undoWrap, { paddingBottom: Math.max(insets.bottom, 12) }]}><View style={styles.undo}><AppText numberOfLines={1} variant="caption" style={{flex:1}}>已取消收藏 {removed.item.word}</AppText><Button variant="ghost" size="sm" onPress={() => void save.run(() => favorites.setFavorite({word:removed.item.word,wordId:removed.item.wordIds[0]},true),()=>setRemoved(undefined),removed.context)}>撤销</Button><Button variant="ghost" size="sm" onPress={()=>setRemoved(undefined)}>关闭</Button></View></View> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0 },
  listContent: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 18, marginTop: 12, marginBottom: spacing[8] },
  resourceAction: { flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'flex-end', gap: 4, minHeight: 44 },
  undoWrap: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 18, paddingTop: 6 },
  undo: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingVertical: 10, paddingHorizontal: 14, borderRadius: 16, backgroundColor: colors.card, shadowColor: '#0f172a', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  emptyList: { flexGrow: 1 },
});
