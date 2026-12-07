// site/src/surfaces/examples: every demo in the site's order, one card each.
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Footer, Header, NeedsBadge } from '../components';
import { DEMOS, status, type Demo } from '../demos/registry';
import { color, font, rem } from '../theme';

type Filter = 'all' | 'ported' | 'partial' | 'planned';
const FILTERS: Filter[] = ['all', 'ported', 'partial', 'planned'];

function Card({ demo, width }: { demo: Demo; width: number }) {
  const { Component } = demo;
  return (
    <View style={[styles.example, { height: width / 1.2 }]}>
      <View style={styles.preview}>{Component ? <Component /> : <Text style={styles.planned}>{demo.id}</Text>}</View>
      {demo.label && <Text style={styles.label}>{demo.label}</Text>}
      {demo.needs?.length ? <NeedsBadge needs={demo.needs} /> : null}
    </View>
  );
}

export function Examples() {
  const { width } = useWindowDimensions();
  const [filter, setFilter] = useState<Filter>('all');
  const data = useMemo(() => DEMOS.filter((d) => filter === 'all' || status(d) === filter), [filter]);
  const count = (f: Filter) => DEMOS.filter((d) => f === 'all' || status(d) === f).length;
  return (
    <FlatList
      style={styles.page}
      contentContainerStyle={styles.content}
      data={data}
      keyExtractor={(d) => d.id}
      // Off-screen demos unmount, as the site's LazyDemo does: their cycles stop with them.
      windowSize={5}
      initialNumToRender={3}
      ListHeaderComponent={
        <View style={styles.head}>
          <Header />
          <View style={styles.filters}>
            {FILTERS.map((f) => (
              <Pressable key={f} onPress={() => setFilter(f)} style={[styles.filter, f === filter && styles.filterActive]}>
                <Text style={[styles.filterText, f === filter && styles.filterTextActive]}>
                  {f} {count(f)}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      }
      ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
      renderItem={({ item }) => <Card demo={item} width={width - rem(2)} />}
      ListFooterComponent={<Footer />}
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.body },
  content: { paddingTop: rem(4), paddingBottom: rem(4), paddingHorizontal: rem(1) },
  head: { gap: rem(2), paddingBottom: rem(2) },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filter: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 99, borderWidth: 1, borderColor: color.border },
  filterActive: { backgroundColor: color.card },
  filterText: { fontFamily: font.primary, fontSize: 12, color: color.muted },
  filterTextActive: { color: color.white },
  example: { overflow: 'hidden', gap: rem(0.75), padding: rem(1), borderRadius: 8, borderWidth: 1, borderColor: color.border, backgroundColor: color.card },
  preview: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  planned: { fontFamily: font.mono, fontSize: 13, color: color.muted },
  label: { fontFamily: font.primary, fontSize: 12, textAlign: 'center', color: color.primary },
});
