import React, { useState, useEffect, useMemo } from 'react';
import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, signInWithPopup, GoogleAuthProvider, signOut, onAuthStateChanged, signInAnonymously } from "firebase/auth";
import { getFirestore, collection, addDoc, query, where, getDocs, serverTimestamp, setDoc, doc, deleteDoc, writeBatch } from "firebase/firestore";
import { Laptop, AlertTriangle, CheckCircle, LogOut, User, Loader2, Wrench, WifiOff, FileDown, ArrowLeft, Settings, Users, Plus, Trash2, Save, AlertOctagon, Clock } from 'lucide-react';

// ==========================================
// 🛠️ 設定區 (部署前請確認！)
// ==========================================
// 🟢 測試模式 (true): 使用記憶體模擬，重整網頁資料會消失。
// 🔴 正式模式 (false): 連接 Google 雲端資料庫，資料永久保存。
const TEST_MODE = true; 

const TEACHER_PIN = "1234"; // 老師後台密碼
// ==========================================

// --- 1. Firebase 初始化 ---
let app, auth, db;
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

try {
  // 您的專屬雲端金鑰
  const firebaseConfig = {
    apiKey: "AIzaSyAt3GylEaZ5V8DYAL_BodP2F-p_ZN2sVbo",
    authDomain: "attendance-system-78ee1.firebaseapp.com",
    projectId: "attendance-system-78ee1",
    storageBucket: "attendance-system-78ee1.firebasestorage.app",
    messagingSenderId: "873214980248",
    appId: "1:873214980248:web:4fa0988bc2c7094f84a0ed"
  };

  // 啟動資料庫
  if (getApps().length > 0) {
    app = getApp();
  } else {
    app = initializeApp(firebaseConfig);
  }
  auth = getAuth(app);
  db = getFirestore(app);

} catch (error) {
  console.error("Firebase Init Error", error);
}

// 格式化輔助函式
const formatTime = (dateObj) => {
  if (!dateObj) return "--:--";
  const d = new Date(dateObj);
  return d.getHours().toString().padStart(2, '0') + ':' + d.getMinutes().toString().padStart(2, '0');
};

const formatDate = (dateStr) => {
  const d = new Date(dateStr);
  return (d.getMonth() + 1) + '/' + d.getDate();
};

// 預設假資料 (測試用)
const MOCK_CLASSES = [
  { 
    id: 'c1', 
    name: '一年 A 班 (範例)', 
    startTime: '08:10', // 預設上課時間
    students: [
      { id: 's1', name: '01 王小明' },
      { id: 's2', name: '02 陳小美' },
      { id: 's3', name: '03 林大華' }
    ] 
  }
];

export default function App() {
  const [user, setUser] = useState(null);
  const [isChromebook, setIsChromebook] = useState(false);
  const [checkInStatus, setCheckInStatus] = useState('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [showMockLogin, setShowMockLogin] = useState(false);
  
  // 老師後台狀態
  const [isTeacherMode, setIsTeacherMode] = useState(false);
  const [showPinInput, setShowPinInput] = useState(false);
  const [pin, setPin] = useState("");
  const [activeTab, setActiveTab] = useState('report'); 
  
  // 資料狀態
  const [classes, setClasses] = useState([]); 
  const [selectedClassId, setSelectedClassId] = useState(""); 
  const [selectedStudentId, setSelectedStudentId] = useState(""); 
  const [attendanceData, setAttendanceData] = useState([]);
  const [loadingData, setLoadingData] = useState(false);
  
  // 記憶體中的模擬資料庫 (用於 Test Mode)
  const [mockAttendanceDB, setMockAttendanceDB] = useState([]);

  // --- 系統啟動 ---
  useEffect(() => {
    const ua = navigator.userAgent || '';
    if (TEST_MODE) {
      setIsChromebook(true);
      if (!auth) setShowMockLogin(true);
    } else {
      setIsChromebook(ua.includes("CrOS"));
    }

    if (!TEST_MODE && auth) {
      signInAnonymously(auth).catch(e => console.error("Auth init error"));
    }

    if (auth) {
      return onAuthStateChanged(auth, (u) => {
        if (u && !u.isAnonymous) {
          setUser(u);
          setShowMockLogin(false);
        }
      });
    }
  }, []);

  useEffect(() => {
    fetchClasses();
  }, []);

  // --- 資料存取層 ---
  
  const fetchClasses = async () => {
    if (TEST_MODE) {
      setClasses(prev => prev.length > 0 ? prev : MOCK_CLASSES);
      if(classes.length > 0 && !selectedClassId) setSelectedClassId(classes[0].id);
      return;
    }
    if (!db) return;
    try {
      const q = query(collection(db, 'artifacts', appId, 'public', 'data', 'classes'));
      const snapshot = await getDocs(q);
      const loadedClasses = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setClasses(loadedClasses);
      if (loadedClasses.length > 0 && !selectedClassId) {
        setSelectedClassId(loadedClasses[0].id);
      }
    } catch (e) {
      console.error("Error fetching classes", e);
    }
  };

  const saveClass = async (newClass) => {
    if (TEST_MODE) {
      setClasses(prev => [...prev, { ...newClass, id: 'mock-' + Date.now() }]);
      return;
    }
    if (!db) return;
    try {
      await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'classes'), newClass);
      fetchClasses();
    } catch (e) {
      alert("儲存失敗: " + e.message);
    }
  };

  const deleteClass = async (classId) => {
    if (!confirm("確定要刪除這個班級嗎？該班級的學生名單將會消失 (但簽到紀錄會保留)。")) return;
    
    if (TEST_MODE) {
      setClasses(prev => prev.filter(c => c.id !== classId));
      return;
    }
    if (!db) return;
    try {
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'classes', classId));
      fetchClasses();
    } catch (e) {
      alert("刪除失敗");
    }
  };

  // 🔥 新增：清空所有簽到紀錄 (危險操作)
  const resetAllAttendance = async () => {
    const confirmText = prompt("⚠️ 危險操作！\n\n這將會刪除「所有班級」的「所有簽到紀錄」。\n請輸入 'RESET' 確認刪除：");
    if (confirmText !== 'RESET') return alert("操作已取消");

    setLoadingData(true);

    if (TEST_MODE) {
      setMockAttendanceDB([]);
      setAttendanceData([]);
      alert("測試資料已清空！");
      setLoadingData(false);
      return;
    }

    if (!db) return;
    try {
      const q = query(collection(db, 'artifacts', appId, 'public', 'data', 'attendance'));
      const snapshot = await getDocs(q);
      
      if (snapshot.empty) {
        alert("目前沒有任何簽到資料。");
        setLoadingData(false);
        return;
      }

      const batch = writeBatch(db);
      snapshot.docs.forEach((doc) => {
        batch.delete(doc.ref);
      });

      await batch.commit();
      setAttendanceData([]);
      alert("所有簽到紀錄已成功清空！");
    } catch (e) {
      console.error("Reset Error", e);
      alert("清空失敗: " + e.message);
    }
    setLoadingData(false);
  };

  // --- 簽到邏輯 ---
  
  const handleLogin = async () => {
    if (TEST_MODE) { setShowMockLogin(true); return; }
    if (!auth) return;
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (error) { setShowMockLogin(true); }
  };

  const handleMockLogin = () => {
    setUser({ uid: 'mock-s-001', displayName: 'Mock User', email: 'mock@test.edu', isMock: true });
  };

  const handleCheckIn = async () => {
    if (!selectedClassId || !selectedStudentId) {
      alert("請選擇班級與姓名");
      return;
    }

    setCheckInStatus('checking');
    
    const currentClass = classes.find(c => c.id === selectedClassId);
    const studentInfo = currentClass?.students.find(s => s.id === selectedStudentId);
    const today = new Date().toISOString().split('T')[0];

    // 測試模式
    if (TEST_MODE || user?.isMock) {
      const isDuplicate = mockAttendanceDB.some(r => r.studentId === selectedStudentId && r.date === today);
      if (isDuplicate) {
        setCheckInStatus('error');
        setStatusMessage("你今天已經簽到過了！(測試模式)");
        return;
      }
      const newRecord = {
        studentId: selectedStudentId,
        date: today,
        checkInTime: new Date(),
        classId: selectedClassId,
        studentName: studentInfo.name
      };
      setTimeout(() => {
        setMockAttendanceDB(prev => [...prev, newRecord]);
        setCheckInStatus('success');
        setStatusMessage(`(測試) 簽到成功！資料已暫存。`);
      }, 500);
      return; 
    }

    // 正式模式
    if (!user || !db) return;

    try {
      const q = query(
        collection(db, 'artifacts', appId, 'public', 'data', 'attendance'),
        where("studentId", "==", selectedStudentId),
        where("date", "==", today)
      );
      const querySnapshot = await getDocs(q);

      if (!querySnapshot.empty) {
        setCheckInStatus('error');
        setStatusMessage("你今天已經簽到過了！");
        return;
      }

      await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'attendance'), {
        uid: user.uid,
        email: user.email,
        classId: selectedClassId,
        studentId: selectedStudentId,
        studentName: studentInfo.name,
        date: today,
        timestamp: serverTimestamp(),
        userAgent: navigator.userAgent
      });

      setCheckInStatus('success');
      setStatusMessage(`簽到成功！`);
    } catch (error) {
      setCheckInStatus('error');
      setStatusMessage("連線問題，請稍後再試。");
    }
  };

  // --- 老師報表邏輯 ---

  const fetchAttendanceData = async () => {
    setLoadingData(true);
    
    if (TEST_MODE) {
      const classRecords = mockAttendanceDB.filter(r => r.classId === selectedClassId);
      setAttendanceData(classRecords);
      setLoadingData(false);
      return;
    }

    if (!db) return;
    try {
      const q = query(
        collection(db, 'artifacts', appId, 'public', 'data', 'attendance'),
        where("classId", "==", selectedClassId)
      );
      const snapshot = await getDocs(q);
      const rawData = snapshot.docs.map(doc => {
        const d = doc.data();
        return {
          ...d,
          checkInTime: d.timestamp ? d.timestamp.toDate() : new Date(),
        };
      });
      setAttendanceData(rawData);
    } catch (e) {
      console.error("Fetch Error", e);
    }
    setLoadingData(false);
  };

  useEffect(() => {
    if (isTeacherMode && activeTab === 'report' && selectedClassId) {
      fetchAttendanceData();
    }
  }, [isTeacherMode, activeTab, selectedClassId, mockAttendanceDB]);

  const processedReport = useMemo(() => {
    const currentClass = classes.find(c => c.id === selectedClassId);
    if (!currentClass || !currentClass.students) return { headers: [], rows: [] };

    let uniqueDates = [...new Set(attendanceData.map(d => d.date))].sort();
    if (uniqueDates.length === 0) {
       uniqueDates = [new Date().toISOString().split('T')[0]];
    }
    
    const rows = currentClass.students.map(student => {
      const row = { id: student.id, name: student.name, stats: { late: 0, absent: 0, present: 0 } };
      
      // 使用該班級設定的時間，若無則預設 08:10
      const startTime = currentClass.startTime || "08:10";

      uniqueDates.forEach(date => {
        const record = attendanceData.find(d => d.studentId === student.id && d.date === date);
        if (!record) {
          row[date] = { status: 'absent', label: '❌' };
          row.stats.absent += 1;
        } else {
          const [h, m] = startTime.split(':');
          const limitTime = new Date(record.checkInTime);
          limitTime.setHours(parseInt(h), parseInt(m), 0);
          
          if (record.checkInTime > limitTime) {
            row[date] = { status: 'late', label: '⚠️', time: record.checkInTime };
            row.stats.late += 1;
          } else {
            row[date] = { status: 'present', label: '✅', time: record.checkInTime };
            row.stats.present += 1;
          }
        }
      });
      return row;
    });

    // 將設定的時間傳回以供顯示
    return { headers: uniqueDates, rows, startTime: currentClass.startTime || "08:10" };
  }, [attendanceData, selectedClassId, classes]);

  const ClassEditor = () => {
    const [name, setName] = useState("");
    const [time, setTime] = useState("08:10"); // 新增時間狀態
    const [studentText, setStudentText] = useState("");

    const handleSave = () => {
      if (!name) return alert("請輸入班級名稱");
      const lines = studentText.split('\n');
      const students = lines
        .map(line => line.trim())
        .filter(line => line.length > 0)
        .map((line, idx) => {
          return { id: `s-${Date.now()}-${idx}`, name: line };
        });

      if (students.length === 0) return alert("錯誤：沒有偵測到學生名單，請確認是否已貼上資料。");

      saveClass({ name, startTime: time, students });
      setName("");
      setTime("08:10");
      setStudentText("");
      alert(`班級「${name}」新增成功！\n上課時間：${time}\n共 ${students.length} 位學生。`);
    };

    return (
      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-200">
        <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
          <Plus size={20} /> 新增班級
        </h3>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">班級名稱</label>
              <input 
                className="w-full border p-2 rounded focus:ring-2 focus:ring-indigo-500 outline-none" 
                placeholder="例如：高一仁班"
                value={name} onChange={e => setName(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">上課時間 (判定遲到)</label>
              <input 
                type="time"
                className="w-full border p-2 rounded focus:ring-2 focus:ring-indigo-500 outline-none" 
                value={time} onChange={e => setTime(e.target.value)}
              />
            </div>
          </div>
          
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">學生名單</label>
            <p className="text-xs text-gray-400 mb-2">請從 Excel 複製「座號+姓名」欄位並直接貼上</p>
            <textarea 
              className="w-full border p-2 rounded h-40 font-mono text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              placeholder={`01 王小明\n02 陳小美\n03 林大華`}
              value={studentText} onChange={e => setStudentText(e.target.value)}
            />
          </div>
          <button onClick={handleSave} className="bg-indigo-600 text-white px-4 py-2 rounded hover:bg-indigo-700 w-full flex justify-center items-center gap-2">
            <Save size={18} /> 儲存班級與設定
          </button>
        </div>
        
        {/* 已建立班級列表 */}
        <div className="mt-8">
          <h4 className="font-bold text-gray-700 mb-2">已建立班級</h4>
          {classes.length === 0 ? <p className="text-gray-400 text-sm">目前無班級資料</p> : (
            <ul className="space-y-2">
              {classes.map(c => (
                <li key={c.id} className="flex justify-between items-center bg-gray-50 p-3 rounded border border-gray-100">
                  <div>
                    <span className="font-bold text-gray-800">{c.name}</span>
                    <span className="text-sm text-gray-500 ml-2">
                      <Clock size={12} className="inline mr-1"/>{c.startTime || "08:10"}
                    </span>
                    <span className={`text-sm ml-2 font-bold ${c.students?.length > 0 ? 'text-green-600' : 'text-red-500'}`}>
                      ({c.students?.length || 0} 人)
                    </span>
                  </div>
                  <button onClick={() => deleteClass(c.id)} className="text-red-400 hover:text-red-600 p-2 rounded hover:bg-red-50" title="刪除班級">
                    <Trash2 size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        
        <div className="mt-12 pt-6 border-t border-gray-200">
           <h4 className="font-bold text-red-600 mb-4 flex items-center gap-2"><AlertOctagon size={20}/> 危險操作區</h4>
           <div className="bg-red-50 p-4 rounded-lg border border-red-100 flex justify-between items-center">
             <div className="text-sm text-red-800">
               <p className="font-bold">清空所有簽到紀錄</p>
               <p>此操作將刪除資料庫中「所有學生」的歷史簽到資料，無法復原。</p>
             </div>
             <button onClick={resetAllAttendance} className="bg-white border border-red-200 text-red-600 hover:bg-red-600 hover:text-white px-4 py-2 rounded font-bold transition-colors">
               清空資料
             </button>
           </div>
        </div>
      </div>
    );
  };

  // --- 主畫面渲染 ---

  if (!isTeacherMode && !isChromebook) {
    return (
      <div className="min-h-screen bg-red-50 flex flex-col items-center justify-center p-6 text-center">
        <div className="bg-white p-8 rounded-2xl shadow-xl max-w-md w-full border border-red-100">
          <AlertTriangle size={64} className="text-red-500 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-gray-800 mb-2">裝置不符合規定</h1>
          <p className="text-gray-600">僅限 Chromebook 使用。</p>
          <button onClick={() => setShowPinInput(true)} className="mt-8 text-xs underline text-gray-400">老師管理</button>
        </div>
        {showPinInput && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white p-6 rounded-lg shadow-xl w-64">
              <h3 className="font-bold mb-4">輸入管理密碼</h3>
              <input type="password" value={pin} onChange={e => setPin(e.target.value)} className="w-full border p-2 rounded mb-4" placeholder="1234" />
              <button onClick={() => { if(pin===TEACHER_PIN){ setIsTeacherMode(true); setShowPinInput(false); } else alert("錯"); }} className="w-full bg-indigo-600 text-white py-2 rounded">確認</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (isTeacherMode) {
    return (
      <div className="min-h-screen bg-gray-50 font-sans">
        <header className="bg-white shadow-sm px-6 py-4 sticky top-0 z-10">
          <div className="flex justify-between items-center mb-4">
            <div className="flex items-center gap-2">
              <Wrench className="text-indigo-600" />
              <h1 className="text-xl font-bold text-gray-800">課堂管理後台</h1>
              {TEST_MODE && <span className="text-xs bg-green-100 text-green-700 px-2 rounded-full">演示模式</span>}
            </div>
            <button onClick={() => setIsTeacherMode(false)} className="text-gray-500 hover:text-gray-700 flex items-center gap-1 text-sm">
              <ArrowLeft size={16} /> 返回簽到
            </button>
          </div>
          <div className="flex gap-4 border-b">
            <button 
              onClick={() => setActiveTab('report')}
              className={`pb-2 px-1 ${activeTab === 'report' ? 'border-b-2 border-indigo-600 text-indigo-600 font-bold' : 'text-gray-500'}`}
            >
              出缺勤報表
            </button>
            <button 
              onClick={() => setActiveTab('classes')}
              className={`pb-2 px-1 ${activeTab === 'classes' ? 'border-b-2 border-indigo-600 text-indigo-600 font-bold' : 'text-gray-500'}`}
            >
              班級設定
            </button>
          </div>
        </header>

        <main className="container mx-auto p-6 max-w-5xl">
          {activeTab === 'classes' ? (
            <ClassEditor />
          ) : (
            <div className="bg-white rounded-xl shadow p-6">
              <div className="flex flex-wrap gap-4 items-end justify-between mb-6">
                <div className="flex gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">選擇班級</label>
                    <select 
                      value={selectedClassId} 
                      onChange={e => setSelectedClassId(e.target.value)}
                      className="border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none min-w-[150px]"
                    >
                      {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                      {classes.length === 0 && <option value="">無班級資料</option>}
                    </select>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-500 bg-gray-50 px-3 py-2 rounded-lg border">
                    <Clock size={16} />
                    <span>本班上課時間：</span>
                    <span className="font-bold text-indigo-600">{processedReport.startTime}</span>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left text-gray-600 border-collapse">
                  <thead className="bg-gray-100 text-xs uppercase text-gray-700">
                    <tr>
                      <th className="px-4 py-3">學生姓名</th>
                      {processedReport.headers.map(d => <th key={d} className="px-4 py-3 whitespace-nowrap">{formatDate(d)}</th>)}
                      <th className="px-4 py-3 bg-red-50 text-red-700 text-center">遲</th>
                      <th className="px-4 py-3 bg-red-100 text-red-800 text-center">曠</th>
                    </tr>
                  </thead>
                  <tbody>
                    {processedReport.rows.map(row => (
                      <tr key={row.id} className="border-b hover:bg-gray-50">
                        <td className="px-4 py-3 font-medium text-gray-900">{row.name}</td>
                        {processedReport.headers.map(date => {
                          const cell = row[date];
                          return (
                            <td key={date} className="px-4 py-3 text-center border-l border-gray-100">
                              <div className="flex flex-col items-center">
                                <span className="text-lg">{cell.label}</span>
                                {cell.time && <span className="text-[10px] text-gray-400">{formatTime(cell.time)}</span>}
                              </div>
                            </td>
                          );
                        })}
                        <td className="px-4 py-3 text-center bg-red-50 font-bold text-red-600">{row.stats.late}</td>
                        <td className="px-4 py-3 text-center bg-red-100 font-bold text-red-800">{row.stats.absent}</td>
                      </tr>
                    ))}
                    {processedReport.rows.length === 0 && <tr><td colSpan="10" className="p-8 text-center text-gray-400">無資料，請先建立班級與名單。</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>
    );
  }

  const currentSelectedClass = classes.find(c => c.id === selectedClassId);
  const studentList = currentSelectedClass?.students || [];

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 font-sans">
      <div className="container mx-auto px-4 py-8 max-w-lg">
        <header className="flex justify-between items-center mb-8">
          <div className="flex items-center gap-2">
            <Laptop className="text-indigo-600" size={28} />
            <div>
              <h1 className="text-xl font-bold text-gray-800">資訊課堂簽到</h1>
              {TEST_MODE && <span className="text-xs bg-green-100 text-green-700 px-2 rounded-full">演示模式</span>}
            </div>
          </div>
          <button onClick={() => setShowPinInput(true)} className="text-gray-400 hover:text-indigo-600 p-2"><Settings size={20} /></button>
        </header>

        <div className="bg-white rounded-2xl shadow-lg border border-indigo-100 overflow-hidden">
          {!user ? (
            <div className="p-8 text-center">
              <div className="w-16 h-16 bg-indigo-100 rounded-full flex items-center justify-center mx-auto mb-4"><User className="text-indigo-600" size={32} /></div>
              <h2 className="text-xl font-bold mb-6 text-gray-800">請先登入 Google 帳號</h2>
              {!showMockLogin ? (
                <button onClick={handleLogin} className="w-full border py-3 rounded-xl hover:bg-gray-50 flex justify-center gap-2 items-center font-bold text-gray-700">
                  <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" className="w-5 h-5" alt="G" /> Google 登入
                </button>
              ) : (
                <button onClick={handleMockLogin} className="w-full bg-amber-500 text-white py-3 rounded-xl font-bold hover:bg-amber-600">測試帳號登入</button>
              )}
            </div>
          ) : (
            <div className="p-8">
              <div className="flex items-center gap-3 mb-6 pb-4 border-b">
                <div className="w-12 h-12 bg-indigo-100 rounded-full flex items-center justify-center font-bold text-indigo-600 text-lg">
                  {user.displayName?.[0]}
                </div>
                <div className="flex-1">
                  <p className="font-bold text-gray-800">{user.displayName}</p>
                  <p className="text-xs text-gray-500">{user.email}</p>
                </div>
                <button onClick={() => { setUser(null); setCheckInStatus('idle'); }} className="text-gray-400 hover:text-red-500"><LogOut size={18} /></button>
              </div>

              {checkInStatus === 'success' ? (
                <div className="bg-green-50 border border-green-200 rounded-xl p-6 text-center animate-in fade-in zoom-in">
                  <CheckCircle size={48} className="text-green-500 mx-auto mb-3" />
                  <h3 className="text-lg font-bold text-green-700">簽到成功！</h3>
                  <p className="text-green-600 mt-1">{statusMessage}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* 1. 選擇班級 */}
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">步驟 1: 選擇班級</label>
                    <select 
                      className="w-full border p-3 rounded-lg bg-gray-50 focus:ring-2 focus:ring-indigo-500 outline-none"
                      value={selectedClassId}
                      onChange={e => { setSelectedClassId(e.target.value); setSelectedStudentId(""); }}
                    >
                      <option value="" disabled>-- 請選擇 --</option>
                      {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>

                  {/* 2. 選擇姓名 */}
                  <div className={`transition-opacity ${!selectedClassId ? 'opacity-50 pointer-events-none' : 'opacity-100'}`}>
                    <label className="block text-sm font-bold text-gray-700 mb-1 flex justify-between">
                      <span>步驟 2: 選擇你的名字</span>
                      <span className={`text-xs ${studentList.length === 0 ? 'text-red-500' : 'text-gray-400'}`}>
                        (共 {studentList.length} 人)
                      </span>
                    </label>
                    
                    <select 
                      className="w-full border p-3 rounded-lg bg-gray-50 focus:ring-2 focus:ring-indigo-500 outline-none"
                      value={selectedStudentId}
                      onChange={e => setSelectedStudentId(e.target.value)}
                      disabled={studentList.length === 0}
                    >
                      <option value="" disabled>-- 請選擇 --</option>
                      {studentList.map(s => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                    
                    {selectedClassId && studentList.length === 0 && (
                       <p className="text-xs text-red-500 mt-2 bg-red-50 p-2 rounded">
                         ⚠️ 系統偵測此班級無學生資料。請老師回到「班級設定」檢查是否已貼上名單。
                       </p>
                    )}
                  </div>

                  {statusMessage && <div className="p-3 bg-red-50 text-red-600 text-sm rounded-lg">{statusMessage}</div>}
                  
                  <button 
                    onClick={handleCheckIn}
                    disabled={!selectedClassId || !selectedStudentId || checkInStatus === 'checking'}
                    className={`w-full font-bold py-4 rounded-xl flex justify-center items-center gap-2 transition-all
                      ${(!selectedClassId || !selectedStudentId) ? 'bg-gray-200 text-gray-400 cursor-not-allowed' : 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-md hover:shadow-lg'}
                    `}
                  >
                    {checkInStatus === 'checking' ? <Loader2 className="animate-spin" /> : '確認簽到'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        
        {showPinInput && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white p-6 rounded-lg shadow-xl w-64">
              <h3 className="font-bold mb-3">老師後台登入</h3>
              <input type="password" value={pin} onChange={e => setPin(e.target.value)} className="w-full border p-2 rounded mb-4 text-center tracking-widest" placeholder="1234" autoFocus />
              <button onClick={() => { if(pin===TEACHER_PIN){ setIsTeacherMode(true); setShowPinInput(false); } else alert("密碼錯誤"); }} className="w-full bg-indigo-600 text-white py-2 rounded">登入</button>
              <button onClick={() => setShowPinInput(false)} className="w-full mt-2 text-gray-400 text-sm">取消</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}