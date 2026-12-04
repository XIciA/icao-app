import type {TeachingRole} from '@icao/contracts/learning-collaboration';
import {TeachingSelectField} from './TeachingSelectField';
export function TeachingRoleField(props:{value:TeachingRole;onChange:(v:TeachingRole)=>void;disabled?:boolean}){return <TeachingSelectField label="申请身份" options={{student:'飞猪学员',teacher:'飞猪教师'}} {...props}/>;}
