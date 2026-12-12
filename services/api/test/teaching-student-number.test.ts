import {it,expect} from 'vitest';
import {nameInitials} from '../src/learning-collaboration/teaching-student-number';
import {teachingStudentNumber} from '@icao/contracts/learning-collaboration';
it('generates display-only initials and enrollment numbers without inventing missing dates',()=>{
 expect(nameInitials('张天禹')).toBe('ZTY');expect(nameInitials('欧阳初')).toBe('OYC');expect(nameInitials('Gary')).toBe('G');expect(nameInitials('John Smith')).toBe('JS');
 expect(teachingStudentNumber(nameInitials('张天禹'),'2026-07-18')).toBe('ZTY20260718');expect(teachingStudentNumber('OYC','')).toBe('OYC待补日期');
});
