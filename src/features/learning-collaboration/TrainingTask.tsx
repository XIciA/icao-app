import { View } from 'react-native';
import { teachingTrainingCounts, type TeachingTask, type TeachingTrainingGoal } from '@icao/contracts/learning-collaboration';
import { AppText, Button, TextField } from '@/components/ui';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { listeningItemsPerLevel } from '@/features/content/training/round-size';
import { TeachingSelectField } from './TeachingSelectField';
import { topicLabels } from './training-labels';
import { colors } from '@/theme';

export function TrainingGoalPicker({ goal, set, busy, index }: {
  goal?: TeachingTrainingGoal | null; set: (next: TeachingTrainingGoal|null)=>void; busy: boolean; index:number;
}) {
  return <View style={{gap:12}}>
    <TeachingSelectField label={'任务类型 '+(index+1)} value={goal?.topicId ?? 'normal'} disabled={busy}
      options={{normal:'普通作业',...topicLabels}} onChange={topicId => set(topicId === 'normal'? null:{topicId,count:10})}/>
    {goal && <>
      <TextField label="练习条数" accessibilityLabel={'任务 '+(index+1)+' 练习条数'} keyboardType="number-pad" maxLength={3}
        editable={!busy} value={String(goal.count || '')} onChangeText={v => { if (/^\d*$/.test(v)) set({...goal,count:Number(v)}); }}/>
      <AppText color={colors.mutedForeground}>可选 1–{teachingTrainingCounts[goal.topicId]} 条。发布后按不同题目计数，完成后自动提交。</AppText>
    </>}
  </View>;
}

export function TrainingTask({task, canPractice}: {task:TeachingTask;canPractice:boolean}) {
  const router = useAppRouter();
  if (!task.training) return null;
  const {topicId, count} = task.training;
  return <View style={{gap:12}}>
    <AppText variant="button">{topicLabels[topicId]} · {count} 条</AppText>
    {canPractice && !task.submissions.length && <>
      <AppText color={colors.mutedForeground}>已练 {task.trainingProgress ?? 0} / {count} 条。完成不同题目并同步后自动提交。</AppText>
      {topicId !== 'phrases' && count > listeningItemsPerLevel && (
        <AppText color={colors.mutedForeground}>每个难度有 {listeningItemsPerLevel} 道题。练完一组后，请换个难度继续，重复练习同一道题只计一次。</AppText>
      )}
      <Button onPress={()=>router.push(topicId === 'phrases' ? '/emergency-phrases' : {pathname:'/content/training', params:{topicId}})}>去练习</Button>
    </>}
  </View>;
}
