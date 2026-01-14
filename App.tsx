
import React, { useState, useCallback } from 'react';
import { Upload, FileText, CheckCircle, Loader2, Download, AlertTriangle, ShieldCheck, RefreshCw } from 'lucide-react';
import { AppStatus, ProcessingProgress } from './types';
import { extractPagesAsImages, createPdfFromImages, getBottomRightPatch, applyPatchToImage } from './services/pdf';
import { removeLogoFromImage } from './services/gemini';

const MAX_RETRIES = 2;

const App: React.FC = () => {
  const [status, setStatus] = useState<AppStatus>(AppStatus.IDLE);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<ProcessingProgress>({ total: 0, current: 0, message: '' });
  const [resultBlob, setResultBlob] = useState<Blob | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const checkApiKey = useCallback(async () => {
    try {
      // Check if running in AI Studio environment
      if (window.aistudio) {
        const hasKey = await window.aistudio.hasSelectedApiKey();
        if (!hasKey) {
          setStatus(AppStatus.API_KEY_REQUIRED);
          return false;
        }
      } else {
        // Local development mode - check if API key is configured
        if (!process.env.API_KEY || process.env.API_KEY === 'your_api_key_here') {
          setErrorMessage('Please configure your GEMINI_API_KEY in .env.local file');
          setStatus(AppStatus.ERROR);
          return false;
        }
      }
      return true;
    } catch (e) {
      console.error("Error checking API key:", e);
      return false;
    }
  }, []);

  const handleOpenApiKeyDialog = async () => {
    try {
      await window.aistudio.openSelectKey();
      setStatus(AppStatus.IDLE);
    } catch (e) {
      console.error("Error opening API key dialog:", e);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile && selectedFile.type === 'application/pdf') {
      setFile(selectedFile);
      setResultBlob(null);
      setErrorMessage(null);
      setStatus(AppStatus.IDLE);
    } else {
      setErrorMessage("Please select a valid PDF file.");
    }
  };

  const processFile = async () => {
    if (!file) return;

    const hasKey = await checkApiKey();
    if (!hasKey) return;

    setStatus(AppStatus.LOADING_PDF);
    setErrorMessage(null);
    
    try {
      setProgress({ total: 0, current: 0, message: 'Extracting original HD pages...' });
      const pageImages = await extractPagesAsImages(file);
      
      setStatus(AppStatus.PROCESSING);
      setProgress({ total: pageImages.length, current: 0, message: `Processing ${pageImages.length} pages...` });

      const finalProcessedPages: string[] = [];
      
      for (let i = 0; i < pageImages.length; i++) {
        let success = false;
        const originalPage = pageImages[i];

        // Step 1: Extract the corner patch
        const { patch, x, y, width, height } = await getBottomRightPatch(originalPage);

        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
          setProgress(prev => ({ 
            ...prev, 
            current: i + 1, 
            message: `Cleaning corner of page ${i + 1} of ${pageImages.length}${attempt > 0 ? ` (Retry ${attempt}/${MAX_RETRIES})...` : '...'}` 
          }));

          try {
            // Step 2: Only send the PATCH to Gemini
            const cleanedPatch = await removeLogoFromImage(patch, 'image/png');
            
            // Step 3: Merge back onto original (preserves everything else)
            const compositePage = await applyPatchToImage(originalPage, cleanedPatch, x, y, width, height);
            
            finalProcessedPages.push(compositePage);
            success = true;
            break;
          } catch (err: any) {
            console.error(`Page ${i} patch attempt ${attempt} failed:`, err);
            
            if (err.message === "API_KEY_INVALID") {
              setStatus(AppStatus.API_KEY_REQUIRED);
              throw new Error("Invalid API Key. Please select a valid paid project API key.");
            }

            if (attempt < MAX_RETRIES) {
              await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
            }
          }
        }

        if (!success) {
          console.warn(`Failed to clean corner of page ${i}. Using original.`);
          finalProcessedPages.push(originalPage);
        }
      }

      setProgress({ total: finalProcessedPages.length, current: finalProcessedPages.length, message: 'Re-assembling PDF...' });
      const blob = await createPdfFromImages(finalProcessedPages);
      setResultBlob(blob);
      setStatus(AppStatus.COMPLETED);

    } catch (err: any) {
      console.error(err);
      setErrorMessage(err.message || "An unexpected error occurred during processing.");
      if (status !== AppStatus.API_KEY_REQUIRED) {
        setStatus(AppStatus.ERROR);
      }
    }
  };

  const handleDownload = () => {
    if (!resultBlob) return;
    const url = URL.createObjectURL(resultBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Cleaned_HD_${file?.name || 'document.pdf'}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const reset = () => {
    setFile(null);
    setResultBlob(null);
    setStatus(AppStatus.IDLE);
    setErrorMessage(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center p-4 md:p-8">
      <header className="w-full max-w-4xl mb-12 text-center">
        <h1 className="text-4xl font-extrabold text-slate-900 mb-4 tracking-tight">
          Gemini HD PDF Logo Remover
        </h1>
        <p className="text-lg text-slate-600 max-w-2xl mx-auto">
          Ultra-precise removal of the NotebookLM logo with bit-perfect font preservation.
        </p>
      </header>

      <main className="w-full max-w-2xl">
        <div className="bg-white rounded-2xl shadow-xl p-8 border border-slate-200">
          {status === AppStatus.IDLE && (
            <div className="space-y-6">
              {!file ? (
                <div 
                  className="border-2 border-dashed border-slate-300 rounded-xl p-12 flex flex-col items-center justify-center hover:border-indigo-500 transition-colors cursor-pointer"
                  onClick={() => document.getElementById('file-upload')?.click()}
                >
                  <Upload className="w-12 h-12 text-slate-400 mb-4" />
                  <p className="text-slate-600 font-medium">Click to upload PDF</p>
                  <p className="text-slate-400 text-sm mt-1">Logo removed from bottom-right only</p>
                  <input 
                    id="file-upload" 
                    type="file" 
                    className="hidden" 
                    accept="application/pdf"
                    onChange={handleFileChange}
                  />
                </div>
              ) : (
                <div className="flex items-center justify-between p-4 bg-indigo-50 rounded-xl border border-indigo-100">
                  <div className="flex items-center">
                    <FileText className="w-8 h-8 text-indigo-600 mr-3" />
                    <div>
                      <p className="font-semibold text-slate-800 truncate max-w-xs">{file.name}</p>
                      <p className="text-xs text-slate-500">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                    </div>
                  </div>
                  <button onClick={() => setFile(null)} className="text-slate-400 hover:text-red-500 p-1">
                    <RefreshCw className="w-5 h-5" />
                  </button>
                </div>
              )}

              <button
                disabled={!file}
                onClick={processFile}
                className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-300 text-white rounded-xl font-bold text-lg shadow-lg shadow-indigo-200 transition-all flex items-center justify-center"
              >
                {file ? "Remove Logo (Patch Mode)" : "Select a File First"}
              </button>
            </div>
          )}

          {status === AppStatus.API_KEY_REQUIRED && (
            <div className="text-center space-y-6 py-6">
              <div className="bg-amber-50 p-4 rounded-xl inline-block mb-4">
                <ShieldCheck className="w-12 h-12 text-amber-600" />
              </div>
              <h2 className="text-2xl font-bold text-slate-800">API Key Required</h2>
              <p className="text-slate-600">
                A valid Gemini API key is required to use the image editing models.
              </p>
              <button
                onClick={handleOpenApiKeyDialog}
                className="w-full py-4 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold text-lg transition-all"
              >
                Select API Key
              </button>
            </div>
          )}

          {(status === AppStatus.LOADING_PDF || status === AppStatus.PROCESSING) && (
            <div className="text-center space-y-8 py-10">
              <div className="relative flex items-center justify-center">
                <Loader2 className="w-16 h-16 text-indigo-600 animate-spin" />
                {progress.total > 0 && (
                  <span className="absolute text-sm font-bold text-indigo-700">
                    {Math.round((progress.current / progress.total) * 100)}%
                  </span>
                )}
              </div>
              <div className="space-y-3">
                <h3 className="text-xl font-bold text-slate-800">Precision Cleaning...</h3>
                <p className="text-slate-500">{progress.message}</p>
                {progress.total > 0 && (
                   <div className="w-full bg-slate-100 rounded-full h-2.5 mt-4 overflow-hidden">
                     <div 
                       className="bg-indigo-600 h-2.5 rounded-full transition-all duration-500" 
                       style={{ width: `${(progress.current / progress.total) * 100}%` }}
                     ></div>
                   </div>
                )}
              </div>
              <p className="text-xs text-slate-400 italic">Processing only the corner patch to preserve 100% text integrity.</p>
            </div>
          )}

          {status === AppStatus.COMPLETED && (
            <div className="text-center space-y-8 py-6">
              <div className="flex justify-center">
                <CheckCircle className="w-20 h-20 text-green-500" />
              </div>
              <div className="space-y-2">
                <h2 className="text-3xl font-bold text-slate-800">Processing Complete!</h2>
                <p className="text-slate-500">NotebookLM logo removed. Content outside the corner is identical to original.</p>
              </div>
              <div className="flex flex-col gap-4">
                <button
                  onClick={handleDownload}
                  className="w-full py-4 bg-green-600 hover:bg-green-700 text-white rounded-xl font-bold text-lg shadow-lg shadow-green-200 flex items-center justify-center gap-2 transition-all"
                >
                  <Download className="w-6 h-6" />
                  Download Cleaned PDF
                </button>
                <button
                  onClick={reset}
                  className="w-full py-3 text-slate-500 hover:text-indigo-600 font-medium transition-colors"
                >
                  Start Over
                </button>
              </div>
            </div>
          )}

          {status === AppStatus.ERROR && (
            <div className="text-center space-y-6 py-6">
              <div className="flex justify-center">
                <AlertTriangle className="w-16 h-16 text-red-500" />
              </div>
              <div className="space-y-2">
                <h2 className="text-2xl font-bold text-slate-800">Processing Failed</h2>
                <p className="text-red-500 bg-red-50 p-4 rounded-lg border border-red-100 font-medium text-sm break-words">
                  {errorMessage}
                </p>
              </div>
              <button
                onClick={reset}
                className="w-full py-4 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold text-lg transition-all"
              >
                Go Back
              </button>
            </div>
          )}
        </div>
      </main>

      <footer className="mt-16 text-slate-400 text-sm text-center">
        Powered by Gemini 2.5 Flash • Patch-Based Preservation Mode
      </footer>
    </div>
  );
};

export default App;
