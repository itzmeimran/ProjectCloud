package app.cloudspace.probe;

import android.app.*;
import android.content.Intent;
import android.os.*;
import android.view.*;

// Test-only instrumentation for the Metro media fixture. No access to a user library.
public final class GestureProbe extends Instrumentation {
  public void onCreate(Bundle extras) { super.onCreate(extras); start(); }
  private View photo(View root, String name) {
    if (name.equals(root.getContentDescription())) return root;
    if (root instanceof ViewGroup) {
      ViewGroup group = (ViewGroup)root;
      for (int i=0; i<group.getChildCount(); i++) {
        View v=photo(group.getChildAt(i),name);
        if (v!=null) return v;
      }
    }
    return null;
  }
  private void check(Activity a,String name,float scale,boolean translated) {
    long limit=SystemClock.elapsedRealtime()+60000;
    float[] last={0,0};
    while (SystemClock.elapsedRealtime()<limit) {
      runOnMainSync(()->{
        View v=photo(a.getWindow().getDecorView(),name);
        if(v!=null){ last[0]=v.getScaleX();last[1]=v.getTranslationX(); }
      });
      if ((scale==0 ? last[0]>1.2 : Math.abs(last[0]-scale)<.05)
          && (!translated || Math.abs(last[1])>10)) return;
      SystemClock.sleep(150);
    }
    throw new AssertionError(name+" scale="+last[0]+" pan="+last[1]);
  }
  private void touch(long start,int action,float x,float other) {
    int n=other==0?1:2;
    MotionEvent.PointerProperties[] props=new MotionEvent.PointerProperties[n];
    MotionEvent.PointerCoords[] points=new MotionEvent.PointerCoords[n];
    for(int i=0;i<n;i++) {
      props[i]=new MotionEvent.PointerProperties();
      props[i].id=i;props[i].toolType=MotionEvent.TOOL_TYPE_FINGER;
      points[i]=new MotionEvent.PointerCoords();
      points[i].x=i==0?x:other;points[i].y=900;points[i].pressure=1;points[i].size=1;
    }
    MotionEvent event=MotionEvent.obtain(start,SystemClock.uptimeMillis(),action,n,props,points,0,0,
        1,1,0,0,InputDevice.SOURCE_TOUCHSCREEN,0);
    try {sendPointerSync(event);} finally {event.recycle();}
  }
  private void doubleTap(){
    SystemClock.sleep(600);
    for(int i=0;i<2;i++){
      long t=SystemClock.uptimeMillis();
      touch(t,0,520,0);touch(t,1,520,0);SystemClock.sleep(40);
    }
  }
  private void drag(){
    long t=SystemClock.uptimeMillis();
    touch(t,0,820,0);
    for(int i=1;i<=8;i++){touch(t,2,820-70*i,0);SystemClock.sleep(40);}
    touch(t,1,260,0);
    SystemClock.sleep(400);
  }
  public void onStart(){
    Bundle b=new Bundle();
    try {
      Intent launch=getTargetContext().getPackageManager().getLaunchIntentForPackage(getTargetContext().getPackageName());
      Activity a=startActivitySync(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      check(a,"Photo 0",1,false);
      drag();check(a,"Photo 1",1,false);b.putString("swipe","PASS");
      doubleTap();check(a,"Photo 1",2,false);b.putString("doubleTap","PASS");
      drag();check(a,"Photo 1",2,true);b.putString("pan","PASS");
      doubleTap();check(a,"Photo 1",1,false);
      b.putString("reset","confirmed");
      long t=SystemClock.uptimeMillis();
      touch(t,0,400,0);
      touch(t,MotionEvent.ACTION_POINTER_DOWN | (1<<8),400,640);
      for(int i=1;i<=8;i++){touch(t,2,400-20*i,640+20*i);SystemClock.sleep(50);}
      touch(t,MotionEvent.ACTION_POINTER_UP | (1<<8),240,800);
      touch(t,1,240,0);
      check(a,"Photo 1",0,false);b.putString("pinch","PASS");
      finish(-1,b);
    } catch(Throwable err){b.putString("error",err.toString());finish(0,b);}
  }
}
