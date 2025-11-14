const { app, BrowserWindow, ipcMain } = require('electron');
const printer = require('node-printer');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

let mainWindow;
let splashScreen;
const DATA_DIR = path.join(app.getPath('userData'), 'data');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Initialize JSON files if they don't exist
const DATA_FILES = {
  jobs: path.join(DATA_DIR, 'print_jobs.json'),
  sales: path.join(DATA_DIR, 'sales.json'),
  expenses: path.join(DATA_DIR, 'expenses.json'),
  monitoredJobs: path.join(DATA_DIR, 'print_job_log.json'), // NEW: Historical log of detected jobs
  costSettings: path.join(DATA_DIR, 'cost_settings.json') // ADDED: For cost settings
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
    // ADDED: Special handling for settings file to write default structure
    if (file.endsWith('cost_settings.json')) {
      fs.writeFileSync(file, JSON.stringify(DEFAULT_COST_SETTINGS, null, 2), 'utf8');
    } else {
      fs.writeFileSync(file, JSON.stringify([]), 'utf8');
    }
  }
});

Object.values(DATA_FILES).forEach(file => {
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify([]), 'utf8');
  }
});

// Helper functions for JSON operations
function readData(file) {
  try {
    const data = fs.readFileSync(file, 'utf8');
    return JSON.parse(data);
  } catch (err) {
    console.error('Error reading file:', err);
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

// Helper to save a single monitored job to the log file
function saveMonitoredJob(jobData) {
  try {
    const jobs = readData(DATA_FILES.monitoredJobs);
    const newJob = { id: uuidv4(), ...jobData, submittedTime: new Date().toISOString() };
    jobs.unshift(newJob); // Add to the start so newest jobs are first
    writeData(DATA_FILES.monitoredJobs, jobs);
    return newJob;
  } catch (error) {
    console.error('Failed to save monitored job to log:', error);
    return null;
  }
}

// Create main window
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
  mainWindow.setMenuBarVisibility(false);
  mainWindow.maximize();
  //mainWindow.autoHideMenuBar(false)
  
  // Open DevTools in development
  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools();
  }
  if(splashScreen){
    splashScreen.close()
  }
}
const createSplashScreen = ()=>{
  splashScreen = new BrowserWindow({
    width: 800,
    height: 480,
    frame: false,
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

  splashScreen.on('closed', () =>{
    splashScreen = null;
  });
}

const initializeApplication = async ()=>{
  createSplashScreen();
  setTimeout(createWindow, 8000);
}
// ===== START PRINT MONITORING =====
  // Start the monitor after the window is created
  startPrintMonitor();
// ===== END PRINT MONITORING =====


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

// ============ NEW: PRINT JOB MONITORING ============
const activeJobs = new Map();


function formatJob(job, printerName) {
  if (!job) return null;

  let duration = null;
  if (job.completedTime && job.processingTime) {
    try {
      // Ensure they are Date objects
      const completed = new Date(job.completedTime);
      const submitted = new Date(job.processingTime);
      if (!isNaN(completed) && !isNaN(submitted)) {
        duration = (completed.getTime() - submitted.getTime()) / 1000;
      }
    } catch (e) {
      console.error("Error calculating duration:", e);
    }
  }

  // Status is often an array, join it.
  const status = Array.isArray(job.status) ? job.status.join(', ') : (job.status || 'N/A');

  return {
    id: job.id,
    printerName: printerName,
    documentName: job.document || 'Unknown Document',
    status: status,
    pages: job.pagesTotal || 0,
    quality: (job.dpi && job.dpi.length) ? `${job.dpi.join('x')} dpi` : (job.options ? job.options['print-quality'] : 'N/A'),
    paperSize: job.media || (job.options ? job.options.media : 'N/A'),
    duration: duration, // in seconds
    user: job.user || 'N/A',
    submittedTime: job.processingTime || new Date()
  };
}

/**
 * Polls printers for job status changes and sends updates to the renderer.
 */
function startPrintMonitor() {
  console.log('Starting print job monitor...');
  
  setInterval(() => {
    if (!mainWindow) {
      return; // Don't do anything if the window isn't open
    }
    
    let defaultPrinterName;
    let currentJobs = [];
    try {
      defaultPrinterName = printer.getDefaultPrinterName();
      if (!defaultPrinterName) {
        // console.warn('No default printer found.');
        return;
      }
      
      // Get list of all jobs from the default printer
      currentJobs = printer.getJobs(defaultPrinterName, 0, 100) || []; // Get last 100 jobs
      
    } catch (error) {
      console.error('Error getting print jobs:', error.message);
      return;
    }

    const currentJobIds = new Set(currentJobs.map(j => j.id));

    // 1. Check for status changes or completions
    for (const [jobId, oldJob] of activeJobs.entries()) {
      if (!currentJobIds.has(jobId)) {
        // Job has disappeared from the queue, assume completed or cancelled
        console.log(`Job ${jobId} removed from queue. Sending final update.`);
        
        // Try to get final job details one last time
        let finalJobData;
        try {
          finalJobData = printer.getJob(defaultPrinterName, jobId);
        } catch (e) {
          // Job is likely purged, use old data with updated status
          finalJobData = oldJob;
          finalJobData.status = oldJob.status.includes('CANCEL') ? 'Cancelled' : 'Completed';
        }

        const formatted = formatJob(finalJobData, defaultPrinterName);
        if(formatted) {
          // Ensure status reflects completion
          if (formatted.status !== 'Completed' && formatted.status !== 'Cancelled') {
             formatted.status = 'Completed (Purged)';
          }
          mainWindow.webContents.send('print-job-updated', formatted);
        }
        activeJobs.delete(jobId);
      } else {
        // Job is still in queue, check for status change
        const newJob = currentJobs.find(j => j.id === jobId);
        if (newJob && JSON.stringify(newJob.status) !== JSON.stringify(oldJob.status)) {
          console.log(`Job ${jobId} status changed to: ${newJob.status}`);
          activeJobs.set(jobId, newJob); // Update stored job
          const formatted = formatJob(newJob, defaultPrinterName);
          if(formatted) {
            mainWindow.webContents.send('print-job-updated', formatted);
          }
          
          // If final status, remove from active monitoring
          const statusStr = (formatted.status || '').toUpperCase();
          if (statusStr.includes('PRINTED') || statusStr.includes('COMPLETED') || statusStr.includes('CANCELLED')) {
            activeJobs.delete(jobId);
          }
        }
      }
    }

    //2. Add new jobs
    for (const job of currentJobs) {
      if (job && job.id && !activeJobs.has(job.id)) {
        console.log(`New job detected: ${job.id}, Document: ${job.document}`);
        activeJobs.set(job.id, job);
        const formatted = formatJob(job, defaultPrinterName);
        if (formatted) {
          mainWindow.webContents.send('print-job-updated', formatted);
        }
      }
    }
  }, 3000); // Poll every 3 seconds
}


// ============ IPC HANDLERS - COST SETTINGS (NEW) ============
/**
 * Get the current cost settings
 */
ipcMain.handle('settings:get', () => {
  // readData will return the parsed JSON or an empty array on error.
  // We check if it's an array (error) and return defaults.
  let settings = readData(DATA_FILES.costSettings);
  if (Array.isArray(settings) || Object.keys(settings).length === 0) {
    return DEFAULT_COST_SETTINGS;
  }
  return settings;
});

/**
 * Save the cost settings
 */
ipcMain.handle('settings:save', (event, settingsData) => {
  return writeData(DATA_FILES.costSettings, settingsData);
});

// ============ IPC HANDLERS - PRINT JOBS ============

ipcMain.handle('jobs:getAll', () => {
  return readData(DATA_FILES.jobs);
});

ipcMain.handle('jobs:add', (event, jobData) => {
  const jobs = readData(DATA_FILES.jobs);
  const newJob = {
    id: Date.now().toString(),
    ...jobData,
    createdAt: new Date().toISOString()
  };
  jobs.push(newJob);
  writeData(DATA_FILES.jobs, jobs);
  return newJob;
});

ipcMain.handle('jobs:update', (event, { id, updates }) => {
  const jobs = readData(DATA_FILES.jobs);
  const index = jobs.findIndex(j => j.id === id);
  if (index !== -1) {
    jobs[index] = { ...jobs[index], ...updates, updatedAt: new Date().toISOString() };
    writeData(DATA_FILES.jobs, jobs);
    return jobs[index];
  }
  return null;
});

ipcMain.handle('jobs:delete', (event, id) => {
  const jobs = readData(DATA_FILES.jobs);
  const filtered = jobs.filter(j => j.id !== id);
  writeData(DATA_FILES.jobs, filtered);
  return true;
});

// ============ IPC HANDLERS - SALES ============

ipcMain.handle('sales:getAll', () => {
  return readData(DATA_FILES.sales);
});

ipcMain.handle('sales:add', (event, saleData) => {
  const sales = readData(DATA_FILES.sales);
  const newSale = {
    id: Date.now().toString(),
    ...saleData,
    createdAt: new Date().toISOString()
  };
  sales.push(newSale);
  writeData(DATA_FILES.sales, sales);
  return newSale;
});

ipcMain.handle('sales:delete', (event, id) => {
  const sales = readData(DATA_FILES.sales);
  const filtered = sales.filter(s => s.id !== id);
  writeData(DATA_FILES.sales, filtered);
  return true;
});

// ============ IPC HANDLERS - EXPENSES ============

ipcMain.handle('expenses:getAll', () => {
  return readData(DATA_FILES.expenses);
});

ipcMain.handle('expenses:add', (event, expenseData) => {
  const expenses = readData(DATA_FILES.expenses);
  const newExpense = {
    id: Date.now().toString(),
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

// ============ IPC HANDLERS - REPORTS ============

ipcMain.handle('reports:getDashboard', () => {
  const jobs = readData(DATA_FILES.jobs);
  const sales = readData(DATA_FILES.sales);
  const expenses = readData(DATA_FILES.expenses);
  
  const today = new Date().toISOString().split('T')[0];
  
  const todayJobs = jobs.filter(j => j.date === today);
  const todaySales = sales.filter(s => s.date === today);
  const todayExpenses = expenses.filter(e => e.date === today);
  
  return {
    jobsToday: todayJobs.length,
    totalSales: todaySales.reduce((sum, s) => sum + parseFloat(s.amount || 0), 0),
    totalExpenses: todayExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0),
    netProfit: todaySales.reduce((sum, s) => sum + parseFloat(s.amount || 0), 0) - 
               todayExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0)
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
  
  return {
    jobs: periodJobs,
    sales: periodSales,
    expenses: periodExpenses,
    totalJobs: periodJobs.length,
    totalSales: periodSales.reduce((sum, s) => sum + parseFloat(s.amount || 0), 0),
    totalExpenses: periodExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0),
    netProfit: periodSales.reduce((sum, s) => sum + parseFloat(s.amount || 0), 0) - 
               periodExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0)
  };
});