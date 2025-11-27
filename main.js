const { app, BrowserWindow, ipcMain } = require('electron');
const wmi = require('node-wmi');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const {v4: uuidv4} = require('uuid');

let mainWindow;
let splashScreen;
const DATA_DIR = path.join(app.getPath('userData'), 'InkCyt\\data');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
// Initialize JSON files if they don't exist
const DATA_FILES = {
  jobs: path.join(DATA_DIR, 'print_jobs.json'),
  sales: path.join(DATA_DIR, 'sales.json'),
  expenses: path.join(DATA_DIR, 'expenses.json'),
  monitoredJobs: path.join(DATA_DIR, 'print_job_log.json'),
  costSettings: path.join(DATA_DIR, 'cost_settings.json')
};

// Default cost settings structure
const DEFAULT_COST_SETTINGS = {
  perPage: 0.05,
  quality: {
    draft: 0.0,
    normal: 0.02,
    best: 0.05
  },
  paper: {
    plain: 0.01,
    glossy: 0.03,
    cardstock: 0.05
  },
  printType: {
    grayscale: 0.0,
    color: 0.10
  }
};

Object.values(DATA_FILES).forEach(file => {
  if (!fs.existsSync(file)) {
    if (file.endsWith('cost_settings.json')) {
      fs.writeFileSync(file, JSON.stringify(DEFAULT_COST_SETTINGS, null, 2), 'utf8');
    } else {
      fs.writeFileSync(file, JSON.stringify([]), 'utf8');
    }
  }
});

// Helper functions for JSON operations
function readData(file) {
  try {
    const data = fs.readFileSync(file, 'utf8');
    return JSON.parse(data);
  } catch (err) {
    console.error('Error reading file:', err);
    if (file.endsWith('cost_settings.json')) {
      return DEFAULT_COST_SETTINGS;
    }
    return [];
  }
}

function writeData(file, data) {
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.error('Error writing file:', err);
    return false;
  }
}

// --- NEW: Cost Calculation Logic ---
function calculateJobCost(job, settings) {
  const quantity = parseFloat(job.quantity) || 0;
  const perPageCost = parseFloat(settings.perPage) || 0;
  
  // Handle potential missing keys in settings gracefully
  const qualityCost = settings.quality ? (parseFloat(settings.quality[job.quality] || 0)) : 0;
  const paperCost = settings.paper ? (parseFloat(settings.paper[job.paperType] || 0)) : 0;
  const printTypeCost = settings.printType ? (parseFloat(settings.printType[job.printType] || 0)) : 0;
  
  // Base cost calculation
  let totalCost = quantity * perPageCost;
  totalCost += qualityCost * quantity;
  totalCost += paperCost * quantity;
  totalCost += printTypeCost * quantity;
  totalCost += parseFloat(job.initialCost || 0);

  return parseFloat(totalCost.toFixed(2));
}
// --- END NEW ---

function saveMonitoredJob(jobData) {
  try {
    const jobs = readData(DATA_FILES.monitoredJobs);
    const newJob = { id: uuidv4(), ...jobData, submittedTime: new Date().toISOString() };
    jobs.unshift(newJob); 
    writeData(DATA_FILES.monitoredJobs, jobs);
    return newJob;
  } catch (error) {
    console.error('Failed to save monitored job to log:', error);
    return null;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      icon: path.join(__dirname,"assets/icon.ico"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile('frontend/index.html');
  mainWindow.setMenuBarVisibility(true);
  mainWindow.maximize();
  mainWindow.setAutoHideMenuBar(true);
  mainWindow.setFocusable(true);
  mainWindow.setHasShadow(true);
  mainWindow.setVibrancy("fullscreen-ui");
  
  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools();
  }
  mainWindow.once('ready-to-show', () => {
    if (splashScreen) {
      splashScreen.close();
    }
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}
const createSplashScreen = ()=>{
  splashScreen = new BrowserWindow({
    width: 700,
    height: 485,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    webPreferences:{
      devTools:false,
      contextIsolation: true
    },
    resizable: false,
    center: true
  });
  splashScreen.loadFile('frontend/splash/index.html');
  splashScreen.setMenuBarVisibility(false);
  splashScreen.setVibrancy("fullscreen-ui");

  splashScreen.on('closed', () =>{
    splashScreen = null;
  });
}

const initializeApplication = async ()=>{
  createSplashScreen();
  setTimeout(createWindow, 5000);
}

startPrintMonitor();

app.whenReady().then(initializeApplication);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// ============ PRINT JOB MONITORING (WMI) ============
const activeJobs = new Map();

function formatJob(job, printerName) {
  if (!job) return null;

  let duration = null;
  if (job.completedTime && job.processingTime) {
    try {
      const completed = new Date(job.completedTime);
      const submitted = new Date(job.processingTime);
      if (!isNaN(completed) && !isNaN(submitted)) {
        duration = (completed.getTime() - submitted.getTime()) / 1000;
      }
    } catch (e) {
      console.error("Error calculating duration:", e);
    }
  }

  const status = Array.isArray(job.status) ? job.status.join(', ') : (job.status || 'N/A');

  return {
    id: job.JobId || job.id,
    printerName: printerName,
    documentName: job.Name || job.document || 'Unknown Document',
    status: status,
    pages: job.TotalPages || job.pagesTotal || 0,
    quality: job.quality || 'N/A',
    paperSize: job.paperSize || 'N/A',
    duration: duration, 
    user: job.Owner || job.user || 'N/A',
    submittedTime: job.processingTime || job.TimeSubmitted || new Date()
  };
}

// function getPrinterStatusFromWMI(statusCode) {
//   const statusMap = {
//     '1': 'Other',
//     '2': 'Unknown',
//     '3': 'Idle',
//     '4': 'Running',
//     '5': 'Stopped'
//   };
//   return statusMap[statusCode] || 'N/A';
// }

// function getJobStatusFromWMI(statusCode) {
//   const jobStatusMap = {
//     '1': 'Other',
//     '2': 'Unknown',
//     '3': 'Hold',
//     '4': 'Processing',
//     '5': 'Processed',
//     '6': 'Cancelled',
//     '7': 'Deleted'
//   };
//   return jobStatusMap[statusCode] || 'Unknown';
// }

// function startPrintMonitor() {
//   console.log('Starting print job monitor with WMI...');
  
//   let isQuerying = false; // Prevent overlapping queries
  
//   monitoringInterval = setInterval(async () => {
//     if (!mainWindow || isQuerying) return;
    
//     isQuerying = true;

//     try {
//       // Query for print jobs using WMI with timeout
//       const jobs = await Promise.race([
//         new Promise((resolve, reject) => {
//           wmi.Query({
//             class: 'Win32_PrintJob',
//             properties: ['JobId', 'Name', 'Owner', 'TimeSubmitted', 'TotalPages', 'Status', 'PrinterName']
//           }, (err, results) => {
//             if (err) reject(err);
//             else resolve(results || []);
//           });
//         }),
//         new Promise((_, reject) => 
//           setTimeout(() => reject(new Error('WMI query timeout')), 5000)
//         )
//       ]);

//       // Get list of printers
//       const printers = await Promise.race([
//         new Promise((resolve, reject) => {
//           wmi.Query({
//             class: 'Win32_Printer',
//             properties: ['Name', 'Status', 'PrinterStatus']
//           }, (err, results) => {
//             if (err) reject(err);
//             else resolve(results || []);
//           });
//         }),
//         new Promise((_, reject) => 
//           setTimeout(() => reject(new Error('WMI printer query timeout')), 5000)
//         )
//       ]);

//       if (!printers || printers.length === 0) {
//         console.log('No printers available');
//         isQuerying = false;
//         return;
//       }

//       const currentJobIds = new Set(jobs.map(j => j.JobId));

//       // Check for completed/removed jobs
//       for (const [jobId, oldJob] of activeJobs.entries()) {
//         if (!currentJobIds.has(jobId)) {
//           const printerName = oldJob.PrinterName || printers[0].Name;
//           oldJob.Status = '5'; // Mark as Processed
          
//           const formatted = formatJob(oldJob, printerName);
//           if (formatted && mainWindow) {
//             mainWindow.webContents.send('print-job-updated', formatted);
//           }
//           activeJobs.delete(jobId);
//         }
//       }

//       // Process current jobs
//       for (const job of jobs) {
//         if (job && job.JobId) {
//           const printerName = job.PrinterName || printers[0].Name;
//           const jobStatus = getJobStatusFromWMI(job.Status);
          
//           if (!activeJobs.has(job.JobId)) {
//             // New job detected
//             activeJobs.set(job.JobId, job);
//             const formatted = formatJob(job, printerName);
//             if (formatted && mainWindow) {
//               formatted.status = jobStatus;
//               mainWindow.webContents.send('print-job-updated', formatted);
//             }
//           } else {
//             // Check if job status changed
//             const oldJob = activeJobs.get(job.JobId);
//             if (oldJob.Status !== job.Status) {
//               activeJobs.set(job.JobId, job);
//               const formatted = formatJob(job, printerName);
//               if (formatted && mainWindow) {
//                 formatted.status = jobStatus;
//                 mainWindow.webContents.send('print-job-updated', formatted);
//               }
//             }
//           }

//           // Remove completed jobs
//           if (jobStatus === 'Processed' || jobStatus === 'Cancelled' || jobStatus === 'Deleted') {
//             activeJobs.delete(job.JobId);
//           }
//         }
//       }
//     } catch (error) {
//       console.error('Error in print monitor:', error.message);
//     } finally {
//       isQuerying = false;
//     }
//   }, 5000); // Increased to 5 seconds to prevent query overlap
// }

function getPrinterStatusFromWMI(statusCode) {
  const statusMap = {
    '1': 'Other',
    '2': 'Unknown',
    '3': 'Idle',
    '4': 'Running',
    '5': 'Stopped'
  };
  return statusMap[statusCode] || 'N/A';
}

function getJobStatusFromWMI(statusCode) {
  const jobStatusMap = {
    '1': 'Other',
    '2': 'Unknown',
    '3': 'Hold',
    '4': 'Processing',
    '5': 'Processed',
    '6': 'Cancelled',
    '7': 'Deleted'
  };
  return jobStatusMap[statusCode] || 'Unknown';
}

function startPrintMonitor() {
  console.log('Starting print job monitor with WMI...');
  
  let isQuerying = false; // Prevent overlapping queries
  
  monitoringInterval = setInterval(async () => {
    if (!mainWindow || isQuerying) return;
    
    isQuerying = true;

    try {
      // Query for print jobs using WMI with timeout
      const jobs = await Promise.race([
        new Promise((resolve, reject) => {
          wmi.Query({
            class: 'Win32_PrintJob',
            properties: ['JobId', 'Name', 'Owner', 'TimeSubmitted', 'TotalPages', 'Status', 'PrinterName']
          }, (err, results) => {
            if (err) reject(err);
            else resolve(results || []);
          });
        }),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('WMI query timeout')), 5000)
        )
      ]);

      // Get list of printers
      const printers = await Promise.race([
        new Promise((resolve, reject) => {
          wmi.Query({
            class: 'Win32_Printer',
            properties: ['Name', 'Status', 'PrinterStatus']
          }, (err, results) => {
            if (err) reject(err);
            else resolve(results || []);
          });
        }),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('WMI printer query timeout')), 5000)
        )
      ]);

      if (!printers || printers.length === 0) {
        console.log('No printers available');
        isQuerying = false;
        return;
      }

      const currentJobIds = new Set(jobs.map(j => j.JobId));

      // Check for completed/removed jobs
      for (const [jobId, oldJob] of activeJobs.entries()) {
        if (!currentJobIds.has(jobId)) {
          const printerName = oldJob.PrinterName || printers[0].Name;
          oldJob.Status = '5'; // Mark as Processed
          
          const formatted = formatJob(oldJob, printerName);
          if (formatted && mainWindow) {
            mainWindow.webContents.send('print-job-updated', formatted);
          }
          activeJobs.delete(jobId);
        }
      }

      // Process current jobs
      for (const job of jobs) {
        if (job && job.JobId) {
          const printerName = job.PrinterName || printers[0].Name;
          const jobStatus = getJobStatusFromWMI(job.Status);
          
          if (!activeJobs.has(job.JobId)) {
            // New job detected
            activeJobs.set(job.JobId, job);
            const formatted = formatJob(job, printerName);
            if (formatted && mainWindow) {
              formatted.status = jobStatus;
              mainWindow.webContents.send('print-job-updated', formatted);
            }
          } else {
            // Check if job status changed
            const oldJob = activeJobs.get(job.JobId);
            if (oldJob.Status !== job.Status) {
              activeJobs.set(job.JobId, job);
              const formatted = formatJob(job, printerName);
              if (formatted && mainWindow) {
                formatted.status = jobStatus;
                mainWindow.webContents.send('print-job-updated', formatted);
              }
            }
          }

          // Remove completed jobs
          if (jobStatus === 'Processed' || jobStatus === 'Cancelled' || jobStatus === 'Deleted') {
            activeJobs.delete(job.JobId);
          }
        }
      }
    } catch (error) {
      console.error('Error in print monitor:', error.message);
    } finally {
      isQuerying = false;
    }
  }, 5000); // Increased to 5 seconds to prevent query overlap
}

// ============ IPC HANDLERS ============

ipcMain.handle('settings:get', () => {
  let settings = readData(DATA_FILES.costSettings);
  if (Array.isArray(settings) || Object.keys(settings).length === 0) {
    return DEFAULT_COST_SETTINGS;
  }
  return settings;
});

ipcMain.handle('settings:save', (event, settingsData) => {
  return writeData(DATA_FILES.costSettings, settingsData);
});

ipcMain.handle('monitoredJobs:getAll', () => {
  return readData(DATA_FILES.monitoredJobs);
});

ipcMain.handle('jobs:getAll', () => {
  return readData(DATA_FILES.jobs);
});

// --- UPDATED: Calculate cost in jobs:add ---
ipcMain.handle('jobs:add', (event, jobData) => {
  try{
    const jobs = readData(DATA_FILES.jobs);
    //const costSettings = readData(DATA_FILES.costSettings);
    
    // 1. Calculate the cost using settings
    //const calculatedCost = calculateJobCost(jobData, costSettings);

    const newJob = {
      id: Date.now().toString(), 
      ...jobData,
      cost: jobData.cost, // 2. Store the calculated cost
      createdAt: new Date().toISOString()
    };
    jobs.push(newJob);
    writeData(DATA_FILES.jobs, jobs);

    const sales = readData(DATA_FILES.sales);
    const newSale = {
      id: `sale-${newJob.id}`,
      jobId: jobData.id,
      date: jobData.date,
      amount: jobData.cost, // 3. Use the calculated cost for the sale
      notes: `Sale for job: ${jobData.jobType} - ${jobData.clientName}`,
      createdAt: new Date().toISOString()
    };
    sales.push(newSale);
    writeData(DATA_FILES.sales, sales);

    return newJob;
  } catch(error){
    console.log(`Error adding job: ${error.message}`)
    return null;
  }
});

// --- UPDATED: Calculate cost in jobs:update ---
ipcMain.handle('jobs:update', (event, jobData) => { 
  const { id, ...updates } = jobData;
  if (!id) return null;

  console.log(`INCOMING UPDATE DATA: ${JSON.stringify(updates.updates)}`)
  const jobs = readData(DATA_FILES.jobs);
  const costSettings = readData(DATA_FILES.costSettings);
  const index = jobs.findIndex(j => j.id === id);
  
  if (index !== -1) {

    try{
      // 1. Calculate new cost based on updates merged with existing data
      const updatedJobData = { ...jobs[index], ...updates.updates };
      //const calculatedCost = calculateJobCost(updatedJobData, costSettings);

      // 2. Save job with new cost
    jobs[index] = { ...updatedJobData, cost: updates.updates.cost, updatedAt: new Date().toISOString() };
      writeData(DATA_FILES.jobs, jobs);
      
      const sales = readData(DATA_FILES.sales);
      const saleIndex = sales.findIndex(s => s.id === `sale-${id}`); 
      
      if (saleIndex !== -1) {
        sales[saleIndex] = {
          ...sales[saleIndex],
          date: updates.updates.date || jobs[index].date,
          amount: updates.updates.cost, // 3. Update sale amount
          notes: `Sale for job: ${updates.updates.jobType || jobs[index].jobType} - ${updates.updates.clientName || jobs[index].clientName}`,
          updatedAt: new Date().toISOString()
        };
        writeData(DATA_FILES.sales, sales);
      } else {
        const newSale = {
          id: `sale-${id}`,
          jobId: id,
          date: jobs[index].date,
          amount: updates.updates.cost, // 3. Use calculated cost
          notes: `Sale for job: ${jobs[index].jobType} - ${jobs[index].clientName}`,
          createdAt: new Date().toISOString()
        };
        sales.push(newSale);
        writeData(DATA_FILES.sales, sales);
      }

      return jobs[index];
    } catch(error){
      console.log(`ERROR TRYING TO UPDATE: ${error}`)
    }
  }
  return null;
});

ipcMain.handle('jobs:delete', (event, id) => {

  try{
    const jobs = readData(DATA_FILES.jobs);
    const index = jobs.filter(j => j.id !== id);
    const sales = readData(DATA_FILES.sales);
    const saleIndex = sales.findIndex(j => j.id === `sale-${id}`);
    //const writeJobsSuccess = writeData(DATA_FILES.jobs, filteredJobs);

    if (index !== -1) {
      //Deleting job record
      jobs.splice(index, 1);
      console.log(`Deleting Job id: ${id}`)
      writeData(DATA_FILES.jobs, jobs)

      //Deleting associated sale record
      if(saleIndex !== -1){
        //Deleting sale record
        sales.splice(saleIndex, 1);
        writeData(DATA_FILES.sales, sales);
      }
      return true;
    }else{
      console.log("Write not successfull")
    }
    
  } catch(error){
    console.log(`FAILED TO DELETE SALE RECORD: ${error}`)
  }
  return false;
});

ipcMain.handle('expenses:getAll', () => {
  return readData(DATA_FILES.expenses);
});

ipcMain.handle('expenses:add', (event, expenseData) => {
  const expenses = readData(DATA_FILES.expenses);
  const newExpense = {
    id: `exp-${Date.now().toString()}`,
    ...expenseData,
    createdAt: new Date().toISOString()
  };
  expenses.push(newExpense);
  writeData(DATA_FILES.expenses, expenses);
  return newExpense;
});

ipcMain.handle('expenses:delete', (event, id) => {
  const expenses = readData(DATA_FILES.expenses);
  const filtered = expenses.filter(e => e.id !== id);
  writeData(DATA_FILES.expenses, filtered);
  return true;
});

ipcMain.handle('reports:getDashboard', () => {
  const jobs = readData(DATA_FILES.jobs);
  const sales = readData(DATA_FILES.sales);
  const expenses = readData(DATA_FILES.expenses);
  
  const today = new Date().toISOString().split('T')[0];
  
  const todayJobs = jobs.filter(j => j.date === today);
  
  const totalSales = sales.reduce((sum, s) => sum + parseFloat(s.amount || 0), 0);
  const totalExpenses = expenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);

  const salesByDate = sales.reduce((acc, sale) => {
    const date = sale.date;
    const amount = parseFloat(sale.amount || 0);
    acc[date] = (acc[date] || 0) + amount;
    return acc;
  }, {});

  const salesLast7Days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dateString = d.toISOString().split('T')[0];
    salesLast7Days.push({
      date: dateString,
      total: salesByDate[dateString] || 0,
    });
  }

  const expensesByCategoryMap = expenses.reduce((acc, expense) => {
    const category = expense.category || 'Other';
    const amount = parseFloat(expense.amount || 0);
    acc[category] = (acc[category] || 0) + amount;
    return acc;
  }, {});

  const expensesByCategory = Object.keys(expensesByCategoryMap).map(category => ({
    category: category,
    total: expensesByCategoryMap[category],
  }));

  return {
    jobsToday: todayJobs.length,
    totalSales: totalSales, 
    totalExpenses: totalExpenses, 
    netProfit: totalSales - totalExpenses, 
    salesLast7Days: salesLast7Days,
    expensesByCategory: expensesByCategory,
  };
});

ipcMain.handle('reports:getByPeriod', (event, { startDate, endDate }) => {
  const jobs = readData(DATA_FILES.jobs);
  const sales = readData(DATA_FILES.sales);
  const expenses = readData(DATA_FILES.expenses);
  
  const filterByDate = (items) => items.filter(item => 
    item.date >= startDate && item.date <= endDate
  );
  
  const periodJobs = filterByDate(jobs);
  const periodSales = filterByDate(sales);
  const periodExpenses = filterByDate(expenses);
  
  const totalSales = periodSales.reduce((sum, s) => sum + parseFloat(s.amount || 0), 0);
  const totalExpenses = periodExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  
  // 1. Profit Breakdown (Daily Sales vs Expenses)
  const dateMap = {}; 

  periodSales.forEach(sale => {
    dateMap[sale.date] = dateMap[sale.date] || { sales: 0, expenses: 0 };
    dateMap[sale.date].sales += parseFloat(sale.amount || 0);
  });

  periodExpenses.forEach(expense => {
    dateMap[expense.date] = dateMap[expense.date] || { sales: 0, expenses: 0 };
    dateMap[expense.date].expenses += parseFloat(expense.amount || 0);
  });

  const profitBreakdown = Object.keys(dateMap).sort().map(date => ({
    date: date,
    sales: dateMap[date].sales,
    expenses: dateMap[date].expenses
  }));

  // 2. Job Type Distribution
  const jobTypeCountMap = periodJobs.reduce((acc, job) => {
    const type = job.jobType || 'Other';
    acc[type] = (acc[type] || 0) + 1;
    return acc;
  }, {});
  
  const jobTypeDistribution = Object.keys(jobTypeCountMap).map(type => ({
    type: type,
    count: jobTypeCountMap[type]
  }));

  return {
    jobs: periodJobs,
    sales: periodSales,
    expenses: periodExpenses,
    totalJobs: periodJobs.length,
    totalSales: totalSales,
    totalExpenses: totalExpenses,
    netProfit: totalSales - totalExpenses,
    profitBreakdown: profitBreakdown,
    jobTypeDistribution: jobTypeDistribution
  };
});