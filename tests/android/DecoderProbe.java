import java.io.File;
public final class DecoderProbe {
  public static void main(String[] args) throws Exception {
    android.os.Bundle result = new android.os.Bundle();
    for (String name : new String[]{"chart.heic", "chart.dng"}) {
      File input = new File(args[0],name);
      try {
        android.graphics.Bitmap bitmap = android.graphics.ImageDecoder.decodeBitmap(
            android.graphics.ImageDecoder.createSource(input), (decoder,info,source) -> {
              if (info.getSize().getWidth()!=320 || info.getSize().getHeight()!=240)
                throw new AssertionError("Invalid dimensions for "+name);
              decoder.setTargetSize(128,96);
              decoder.setAllocator(android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE);
            });
        if (bitmap.getWidth()!=128 || bitmap.getHeight()!=96) throw new AssertionError(name);
        bitmap.recycle();
        result.putString(name, "decoded 128x96"); System.out.println(name+" decoded");
      } catch (java.io.IOException unsupported) {
        result.putString(name, "decoder unavailable"); System.out.println(name+" unsupported");
      }
    }
    if (android.os.Build.VERSION.SDK_INT>=35) {
      File pdf=new File(args[0],"protected.pdf");
      try {
        for (String password : new String[]{"wrong", "fixture-only"}) {
          android.os.ParcelFileDescriptor fd=android.os.ParcelFileDescriptor.open(pdf,
              android.os.ParcelFileDescriptor.MODE_READ_ONLY);
          try (android.graphics.pdf.PdfRenderer renderer = new android.graphics.pdf.PdfRenderer(fd,
              new android.graphics.pdf.LoadParams.Builder().setPassword(password).build())) {
            if ("wrong".equals(password) || renderer.getPageCount()!=1) throw new AssertionError("password");
            try (android.graphics.pdf.PdfRenderer.Page page=renderer.openPage(0)) {
              android.graphics.Bitmap bitmap=android.graphics.Bitmap.createBitmap(200,300,
                  android.graphics.Bitmap.Config.ARGB_8888);
              page.render(bitmap,null,null,android.graphics.pdf.PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
              bitmap.recycle();
            }
          } catch (SecurityException denied) {
            fd.close();
            if (!"wrong".equals(password)) throw denied;
          }
        }
        result.putString("protectedPDF","wrong rejected, correct rendered");
      } finally { System.out.println(result); }
    }
  }

}
