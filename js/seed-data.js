window.SEED_DATA = {
  buildings: ["Building A", "Building B", "Building C", "Building D"],
  zones: ["โถงต้อนรับ", "ห้องน้ำ", "ห้องเรียน", "ทางเดิน", "โรงอาหาร", "สำนักงาน", "พื้นที่ส่วนกลาง"],
  staff: [],
  forms: [
    {
      id: "frm-restroom",
      title: "แบบประเมินห้องน้ำมาตรฐาน",
      desc: "ตรวจความสะอาดพื้น สุขภัณฑ์ กลิ่น และวัสดุสิ้นเปลือง",
      questions: [
        "ความสะอาดของพื้นห้องน้ำ แห้ง ไม่ลื่น ไม่มีคราบสกปรก",
        "ความสะอาดของโถสุขภัณฑ์ อ่างล้างมือ และกระจกเงา",
        "กลิ่นภายในห้องน้ำ ปราศจากกลิ่นไม่พึงประสงค์",
        "ความพร้อมของกระดาษชำระ สบู่ล้างมือ และถังขยะไม่ล้น"
      ]
    },
    {
      id: "frm-general",
      title: "แบบประเมินพื้นที่ทั่วไป / ห้องเรียน / สำนักงาน",
      desc: "ตรวจพื้น โต๊ะเก้าอี้ กระจก และการจัดเก็บขยะ",
      questions: [
        "ความสะอาดของพื้นทางเดิน ปราศจากฝุ่นและเศษขยะ",
        "ความเรียบร้อยของโต๊ะ เก้าอี้ และอุปกรณ์ภายในห้อง",
        "ความสะอาดของกระจก ประตู และจุดสัมผัสร่วม",
        "การจัดการถังขยะและการคัดแยกขยะเรียบร้อย"
      ]
    }
  ],
  locations: [
    {
      id: "loc-1",
      code: "LOC-01",
      name: "โถงล็อบบี้ต้อนรับ อาคารหลัก",
      zone: "โถงต้อนรับ",
      formId: "frm-general"
    },
    {
      id: "loc-2",
      code: "LOC-02",
      name: "ห้องน้ำหญิง อาคาร 1 ชั้น 1",
      zone: "ห้องน้ำ",
      formId: "frm-restroom"
    },
    {
      id: "loc-3",
      code: "LOC-03",
      name: "โรงอาหารกลาง โซนที่นั่ง A",
      zone: "โรงอาหาร",
      formId: "frm-general"
    },
    {
      id: "loc-4",
      code: "LOC-04",
      name: "ห้องน้ำชาย อาคาร 2 ชั้น 2",
      zone: "ห้องน้ำ",
      formId: "frm-restroom"
    },
    {
      id: "loc-5",
      code: "LOC-05",
      name: "ห้องประชุมใหญ่ ชั้น 3",
      zone: "สำนักงาน",
      formId: "frm-general"
    },
    {
      id: "loc-6",
      code: "LOC-06",
      name: "ห้องน้ำโซนฟิตเนสและสโมสร",
      zone: "ห้องน้ำ",
      formId: "frm-restroom"
    },
    {
      id: "loc-7",
      code: "LOC-07",
      name: "ทางเดินเชื่อมอาคาร 1–2",
      zone: "ทางเดิน",
      formId: "frm-general"
    },
    {
      id: "loc-8",
      code: "LOC-08",
      name: "ห้องสมุดกลาง ชั้น 2",
      zone: "ห้องเรียน",
      formId: "frm-general"
    }
  ],
  evaluations: [
    {
      id: "EV-1001",
      locationId: "loc-4",
      formId: "frm-restroom",
      timestamp: new Date(Date.now() - 1000 * 60 * 95).toISOString(),
      avgScore: 2.0,
      resolved: false,
      comment: "พื้นบริเวณอ่างล้างมือเปียกน้ำ และกระดาษชำระหมด",
      photo: "",
      answers: [
        { question: "ความสะอาดของพื้นห้องน้ำ แห้ง ไม่ลื่น ไม่มีคราบสกปรก", score: 2 },
        { question: "ความสะอาดของโถสุขภัณฑ์ อ่างล้างมือ และกระจกเงา", score: 3 },
        { question: "กลิ่นภายในห้องน้ำ ปราศจากกลิ่นไม่พึงประสงค์", score: 2 },
        { question: "ความพร้อมของกระดาษชำระ สบู่ล้างมือ และถังขยะไม่ล้น", score: 1 }
      ]
    },
    {
      id: "EV-1002",
      locationId: "loc-7",
      formId: "frm-general",
      timestamp: new Date(Date.now() - 1000 * 60 * 180).toISOString(),
      avgScore: 2.25,
      resolved: false,
      comment: "มีเศษใบไม้และฝุ่นบริเวณทางเชื่อมฝั่งทิศใต้",
      photo: "",
      answers: [
        { question: "ความสะอาดของพื้นทางเดิน ปราศจากฝุ่นและเศษขยะ", score: 2 },
        { question: "ความเรียบร้อยของโต๊ะ เก้าอี้ และอุปกรณ์ภายในห้อง", score: 3 },
        { question: "ความสะอาดของกระจก ประตู และจุดสัมผัสร่วม", score: 2 },
        { question: "การจัดการถังขยะและการคัดแยกขยะเรียบร้อย", score: 2 }
      ]
    },
    {
      id: "EV-1003",
      locationId: "loc-1",
      formId: "frm-general",
      timestamp: new Date(Date.now() - 1000 * 60 * 240).toISOString(),
      avgScore: 4.0,
      resolved: true,
      comment: "สะอาดเรียบร้อยมาก กลิ่นหอมสดชื่น",
      photo: "",
      answers: [
        { question: "ความสะอาดของพื้นทางเดิน ปราศจากฝุ่นและเศษขยะ", score: 4 },
        { question: "ความเรียบร้อยของโต๊ะ เก้าอี้ และอุปกรณ์ภายในห้อง", score: 4 },
        { question: "ความสะอาดของกระจก ประตู และจุดสัมผัสร่วม", score: 4 },
        { question: "การจัดการถังขยะและการคัดแยกขยะเรียบร้อย", score: 4 }
      ]
    },
    {
      id: "EV-1004",
      locationId: "loc-2",
      formId: "frm-restroom",
      timestamp: new Date(Date.now() - 1000 * 60 * 300).toISOString(),
      avgScore: 3.75,
      resolved: true,
      comment: "ตรวจรอบเช้า เรียบร้อยดี",
      photo: "",
      answers: [
        { question: "ความสะอาดของพื้นห้องน้ำ แห้ง ไม่ลื่น ไม่มีคราบสกปรก", score: 4 },
        { question: "ความสะอาดของโถสุขภัณฑ์ อ่างล้างมือ และกระจกเงา", score: 4 },
        { question: "กลิ่นภายในห้องน้ำ ปราศจากกลิ่นไม่พึงประสงค์", score: 3 },
        { question: "ความพร้อมของกระดาษชำระ สบู่ล้างมือ และถังขยะไม่ล้น", score: 4 }
      ]
    },
    {
      id: "EV-1005",
      locationId: "loc-5",
      formId: "frm-general",
      timestamp: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(),
      avgScore: 3.75,
      resolved: true,
      comment: "พร้อมใช้งานประชุมช่วงบ่าย",
      photo: "",
      answers: [
        { question: "ความสะอาดของพื้นทางเดิน ปราศจากฝุ่นและเศษขยะ", score: 4 },
        { question: "ความเรียบร้อยของโต๊ะ เก้าอี้ และอุปกรณ์ภายในห้อง", score: 4 },
        { question: "ความสะอาดของกระจก ประตู และจุดสัมผัสร่วม", score: 3 },
        { question: "การจัดการถังขยะและการคัดแยกขยะเรียบร้อย", score: 4 }
      ]
    }
  ]
};
