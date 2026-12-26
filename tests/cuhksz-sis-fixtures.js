/* 测试用数据：input 来自 CUHKSZ-SIS-sample.txt，由脚本抽取；expected 为对应课程信息。 */
window.CUHKSZ_SIS_FIXTURES = [
  {
    name: "sample1",
    input: "PHY 1001 - L01   Mechanics\nCUHK(SZ) | 2026-27 Term 2 | Lecture\nReturn to Shopping Cart\nView Search Results\nSelect Class\nClass Details\nStatus\nOpen\nOpen\nClass Number\n1630\nSession\nRegular Academic Session\nUnits\n3 units\nInstruction Mode\nIn Person\nLecture\nRequired\nTutorial\nRequired\nClass Components\nCourse ID\n000016\nOffer Nbr\n1\nCareer\nUndergraduate\nDates\n2027/1/11 - 2027/5/14\nGrading\nGraded\nLocation\nMain Campus\nCampus\nMain Campus\nMeeting Information\nDays & Times\tRoom\tInstructor\tMeeting Dates\nTuTh 10:30 - 11:50\nTeaching Complex C201\nQi QIAN\n2027/01/11 - 2027/05/14",
    expected: {"code": "PHY 1001 - L", "section": "01", "name": "Mechanics", "teacher": "Qi QIAN", "meetings": [{"day": 2, "start": 630, "end": 710}, {"day": 4, "start": 630, "end": 710}]}
  },
  {
    name: "sample2",
    input: "ECE 3070 - L01   Computer Organization and Systems\nCUHK(SZ) | 2026-27 Term 2 | Lecture\nReturn to Shopping Cart\nView Search Results\nSelect Class\nClass Details\nStatus\nOpen\nOpen\nClass Number\n2819\nSession\nRegular Academic Session\nUnits\n3 units\nInstruction Mode\nIn Person\nLecture\nRequired\nTutorial\nRequired\nClass Components\nCourse ID\n003271\nOffer Nbr\n1\nCareer\nUndergraduate\nDates\n2027/1/11 - 2027/5/14\nGrading\nGraded\nLocation\nMain Campus\nCampus\nMain Campus\nMeeting Information\nDays & Times\tRoom\tInstructor\tMeeting Dates\nTuTh 15:30 - 16:50\nTeaching B Bldg 102\nTao YE\n2027/01/11 - 2027/05/14",
    expected: {"code": "ECE 3070 - L", "section": "01", "name": "Computer Organization and Systems", "teacher": "Tao YE", "meetings": [{"day": 2, "start": 930, "end": 1010}, {"day": 4, "start": 930, "end": 1010}]}
  },
  {
    name: "sample3",
    input: "ECE 3070 - T02   Computer Organization and Systems\nCUHK(SZ) | 2026-27 Term 2 | Tutorial\nReturn to Shopping Cart\nView Search Results\nSelect Class\nClass Details\nStatus\nOpen\nOpen\nClass Number\n2821\nSession\nRegular Academic Session\nUnits\n3 units\nInstruction Mode\nIn Person\nLecture\nRequired\nTutorial\nRequired\nClass Components\nCourse ID\n003271\nOffer Nbr\n1\nCareer\nUndergraduate\nDates\n2027/1/11 - 2027/5/14\nGrading\nGraded\nLocation\nMain Campus\nCampus\nMain Campus\nMeeting Information\nDays & Times\tRoom\tInstructor\tMeeting Dates\nWe 19:00 - 19:50\nTeaching B Bldg 307\nStaff\n2027/01/11 - 2027/05/14",
    expected: {"code": "ECE 3070 - T", "section": "02", "name": "Computer Organization and Systems", "teacher": "Staff", "meetings": [{"day": 3, "start": 1140, "end": 1190}]}
  }
];
