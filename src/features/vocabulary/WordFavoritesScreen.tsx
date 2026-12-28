import { WordLookup } from '@/features/discovery-next/WordLookup';
import { useAuth } from '@/features/auth/AuthProvider';
import { favoriteOriginLabel } from './favorite-origin';
import { useWordLookupUpdates } from '@/features/question-bank/static-word-lookup/use-word-lookup';
import { RefreshCw, Star, WifiOff } from '@/components/ui/icons';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { EmptyState, InlineLoadingState } from '@/components/states/EmptyState';
import { AppText, Screen } from '@/components/ui';
import { getStaticWordLookupEntries } from '@/features/question-bank/static-word-lookup/repository';
import { colors, radii, spacing } from '@/theme';
import { buildWordFavoriteItems, type WordFavoriteItem } from './favorites';
import { migrateLegacyVocabularyFavorites, useWordFavorites } from './progress-store';
import { useVocabularyCatalog } from './use-vocabulary-catalog';

export function WordFavoritesScreen() {
  const lookupRevision = useWordLookupUpdates();
  const favorites = useWordFavorites();
  const accountId = useAuth().session?.user.id;
  const origins = favorites.origins;
  const [opened, setOpened] = useState<WordFavoriteItem>();
  useEffect(() => setOpened(undefined), [accountId]);
  const { loadResult, loadError, retry } = useVocabularyCatalog();
  const books = useMemo(() => loadResult?.dataset.books ?? [], [loadResult]);

  useEffect(() => {
    if (favorites.ready && books.length) void migrateLegacyVocabularyFavorites(books);
  }, [books, favorites.ready, favorites.state.updatedAt]);

  const items = useMemo(() => buildWordFavoriteItems({
    books,
    lookupEntries: getStaticWordLookupEntries(),
    state: favorites.state,
    local: origins?.local,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [books, favorites.state, lookupRevision, origins]);

  const loadingVocabulary = !loadResult && !loadError;

  return (
    <Screen canvas={colors.grouped} contentStyle={styles.screen} header={<TopBar title="单词收藏" />}>
      {!favorites.ready ? (
        <InlineLoadingState label="正在加载单词收藏…" />
      ) : items.length || loadError ? (
        <FlatList
          contentContainerStyle={styles.listContent}
          data={items}
          keyExtractor={(item) => item.key}
          ListHeaderComponent={loadError ? (
            <View style={styles.warning}>
              <WifiOff color={colors.accent} size={18} />
              <View style={styles.warningCopy}>
                <AppText variant="button">词书资源暂时不可用</AppText>
                <AppText variant="caption">部分单词和释义暂时无法显示，请联网后重试。</AppText>
              </View>
              <Pressable accessibilityLabel="重试加载词书资源" accessibilityRole="button" onPress={retry} style={({ pressed }) => [styles.retry, pressed ? styles.pressed : null]}>
                <RefreshCw color={colors.accent} size={18} />
              </Pressable>
            </View>
          ) : loadingVocabulary ? <AppText variant="micro">正在加载词书和释义…</AppText> : null}
          ListEmptyComponent={(
            <EmptyState
              actionLabel="重试加载词书"
              description="重新加载词书后，会自动补齐暂时无法显示的单词和释义。"
              icon={Star}
              onAction={retry}
              title="暂时没有可显示的收藏"
              tone="amber"
            />
          )}
          renderItem={({ item }) => (
            <FavoriteWordCard
              item={item}
              onOpen={() => setOpened(item)}
              origin={favoriteOriginLabel(origins, { word: item.word, wordId: item.wordIds[0] })}
              onRemove={() => favorites.setFavorite({ word: item.word, wordId: item.wordIds[0] }, false)}
            />
          )}
          showsVerticalScrollIndicator={false}
        />
      ) : loadingVocabulary ? (
        <InlineLoadingState label="正在加载单词收藏…" />
      ) : (
        <EmptyState
          description="在题库、单词学习、陆空通话精听或航空英语精读中点击收藏，单词都会出现在这里。"
          icon={Star}
          title="暂无单词收藏"
          tone="amber"
        />
      )}
      {opened && <WordLookup word={opened.word} sentence={opened.example ?? ''} translation={opened.exampleTranslation}
        vocabularyWord={books.flatMap(book => book.words).find(word => word.id === opened.wordIds[0])}
        onClose={() => setOpened(undefined)} />}
    </Screen>
  );
}

function FavoriteWordCard({ item, onRemove, onOpen, origin }: { origin: string; onOpen: () => void; item: WordFavoriteItem; onRemove: () => Promise<unknown> | unknown }) {
  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <View style={styles.titleCopy}>
          <AppText variant="sectionTitle" accessibilityRole="button" onPress={onOpen}>{item.word}</AppText>
          <AppText variant="micro">{origin}</AppText>
        </View>
        <Pressable accessibilityLabel={`取消收藏${item.word}`} accessibilityRole="button" hitSlop={8} onPress={() => { void onRemove(); }} style={({ pressed }) => [styles.favoriteButton, pressed ? styles.pressed : null]}>
          <Star color={colors.accent} fill={colors.accent} size={20} />
        </Pressable>
      </View>
      <AppText color={colors.foreground}>{item.meaning}</AppText>
      {item.sources.includes('lookup') && item.aviationMeaning !== item.meaning ? <AppText variant="caption">航空释义：{item.aviationMeaning}</AppText> : null}
      {item.generalMeaning ? <AppText variant="caption">常用释义：{item.generalMeaning}</AppText> : null}
      {item.bookNames.length ? <AppText variant="micro">词书：{item.bookNames.join('、')}</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0 },
  listContent: { width: '100%', maxWidth: 680, alignSelf: 'center', flexGrow: 1, gap: spacing[3], paddingHorizontal: 18, paddingTop: 12, paddingBottom: spacing[8] },
  warning: { alignItems: 'center', backgroundColor: 'rgba(183,118,16,0.10)', borderRadius: radii.lg, flexDirection: 'row', gap: spacing[3], padding: spacing[3] },
  warningCopy: { flex: 1 },
  retry: { alignItems: 'center', borderRadius: radii.full, height: 38, justifyContent: 'center', width: 38 },
  card: { backgroundColor: colors.card, borderRadius: 20, gap: spacing[2], padding: spacing[4] },
  titleRow: { alignItems: 'flex-start', flexDirection: 'row', gap: spacing[3], justifyContent: 'space-between' },
  titleCopy: { flex: 1, gap: spacing[2] },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  favoriteButton: { alignItems: 'center', borderRadius: radii.full, height: 40, justifyContent: 'center', width: 40 },
  pressed: { backgroundColor: 'rgba(60,60,67,0.06)' },
});
